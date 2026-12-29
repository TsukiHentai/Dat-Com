import { NextRequest, NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { cookies } from "next/headers";
import { z } from "zod";
import { db } from "../../../lib/db";
import { fold, portionPrice } from "../../../lib/domain";
import { memberIdentityKey, memberNameConflict } from "../../../lib/members";
import { weekDates } from "../../../lib/calendar";
import { readMealMonth } from "../../../lib/meal-calendar";

const uuid = z.uuid();
const str = z.string().trim().min(1).max(200);
const mutationActions = new Set([
  "dish-image", "delete-dish-image", "members", "member", "settings",
  "dish-catalog", "menu", "delete-order", "order", "cancel", "status",
  "paid", "pickup-add", "pickup-remove", "pickup-paid",
]);

function requestMetadata(req: NextRequest) {
  const candidate = process.env.TRUST_PROXY === "cloudflare"
    ? req.headers.get("cf-connecting-ip")?.trim() || ""
    : process.env.TRUST_PROXY === "real-ip"
      ? req.headers.get("x-real-ip")?.trim() || ""
      : "";
  const ipAddress = isIP(candidate) ? candidate : null;
  const userAgent = req.headers.get("user-agent") || "";
  const device = /ipad|tablet/i.test(userAgent)
    ? "Máy tính bảng"
    : /mobile|iphone|android/i.test(userAgent)
      ? "Điện thoại"
      : userAgent
        ? "Máy tính"
        : "Thiết bị chưa xác định";
  const browser = /edg\//i.test(userAgent)
    ? "Edge"
    : /firefox\//i.test(userAgent)
      ? "Firefox"
      : /chrome\//i.test(userAgent)
        ? "Chrome"
        : /safari\//i.test(userAgent)
          ? "Safari"
          : "Trình duyệt khác";
  const os = /android/i.test(userAgent)
    ? "Android"
    : /iphone|ipad|ios/i.test(userAgent)
      ? "iOS"
      : /windows/i.test(userAgent)
        ? "Windows"
        : /mac os/i.test(userAgent)
          ? "macOS"
          : /linux/i.test(userAgent)
            ? "Linux"
            : "không rõ hệ điều hành";
  return { ipAddress, deviceLabel: `${device} · ${browser}/${os}` };
}

function auditSignature(sid: string, secret: string) {
  return createHmac("sha256", secret).update(sid).digest("hex");
}

function hasAuditAccess(req: NextRequest, sid: string) {
  const secret = process.env.COMTRUA_AUDIT_PASSWORD;
  if (!secret || secret.length < 16) return false;
  const cookie = req.cookies.get("lunch-audit-admin")?.value || "";
  const [cookieSid, signature] = cookie.split(".");
  if (cookieSid !== sid || !signature) return false;
  const actual = Buffer.from(signature);
  const expected = Buffer.from(auditSignature(sid, secret));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function appendActivity(
  sql: ReturnType<typeof db>,
  groupId: string,
  sessionId: string | null,
  action: string,
  subjectId: string | null,
  changes: Record<string, unknown>,
  outcome: "success" | "rejected",
  metadata: ReturnType<typeof requestMetadata>,
) {
  await sql`INSERT INTO activity_logs(group_id,session_id,action,subject_id,changes,outcome,actor_label,ip_address,device_label)
    VALUES(${groupId},${sessionId},${action},${subjectId},${sql.json(changes)},${outcome},'Phiên nhóm · chưa xác định',${metadata.ipAddress},${metadata.deviceLabel})`;
}

function auditChanges(action: string, body: Record<string, any>) {
  if (action === "menu")
    return {
      date: body.date,
      price: body.price,
      cutoff: body.cutoff,
      items: Array.isArray(body.items)
        ? body.items.slice(0, 100).map((item) => ({
            name: typeof item?.name === "string" ? item.name.slice(0, 200) : "",
            category: typeof item?.category === "string" ? item.category.slice(0, 80) : "",
            price: Number.isInteger(item?.price) ? item.price : null,
            standalone: !!item?.standalone,
            sold_out: !!item?.sold_out,
          }))
        : [],
    };
  if (action === "order")
    return {
      member_id: typeof body.member === "string" ? body.member : null,
      portions: Array.isArray(body.portions)
        ? body.portions.slice(0, 30).map((portion) => ({
            quantity: portion?.quantity,
            items: Array.isArray(portion?.items)
              ? portion.items.slice(0, 20).map((id: unknown) => (typeof id === "string" ? id.slice(0, 100) : ""))
              : [],
          }))
        : [],
    };
  if (action === "settings")
    return { settings: body.value && typeof body.value === "object" ? body.value : {} };
  if (action === "members")
    return {
      added_count: Array.isArray(body.names) ? body.names.length : 0,
      names: Array.isArray(body.names)
        ? body.names.slice(0, 100).map((name) => (typeof name === "string" ? name.slice(0, 200) : ""))
        : [],
    };
  if (action === "member")
    return {
      name: typeof body.name === "string" ? body.name.slice(0, 200) : "",
      active: !!body.active,
      eligible: !!body.eligible,
    };
  if (action === "dish-image" || action === "delete-dish-image")
    return { dish_name: typeof body.name === "string" ? body.name.slice(0, 200) : "", image_changed: true };
  if (action === "pickup-add" || action === "pickup-remove" || action === "pickup-paid")
    return { pickup_date: body.pickupDate, member_id: body.memberId, paid: body.paid };
  if (action === "paid") return { paid: !!body.paid };
  if (action === "status") return { status: body.status };
  return {};
}

async function context(req: NextRequest) {
  const sql = db();
  const [created] =
    await sql`INSERT INTO groups(name,access_hash,admin_hash) VALUES('CƠM TRƯA 365',gen_random_uuid()::text,gen_random_uuid()::text) ON CONFLICT DO NOTHING RETURNING id`;
  const [g] = created
    ? [created]
    : await sql`SELECT id,name FROM groups ORDER BY created_at LIMIT 1`;
  const jar = await cookies();
  let sid = jar.get("lunch-session")?.value || "";
  const [session] = sid && uuid.safeParse(sid).success
    ? await sql`SELECT id,admin FROM sessions WHERE id=${sid} AND group_id=${g.id} AND expires_at>now()`
    : [];
  let admin = !!session?.admin;
  if (!session) {
    const [s] =
      await sql`INSERT INTO sessions(group_id,admin) VALUES(${g.id},false) RETURNING id`;
    sid = s.id;
    admin = false;
    jar.set("lunch-session", sid, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 2592000,
    });
    await appendActivity(
      sql,
      g.id,
      sid,
      "session-created",
      null,
      { event: "Phiên mới được tạo" },
      "success",
      requestMetadata(req),
    );
  }
  await sql`INSERT INTO settings(group_id) VALUES(${g.id}) ON CONFLICT(group_id) DO NOTHING`;
  return { sql, g, sid, admin };
}
export async function POST(req: NextRequest) {
  let failureScope:
    | {
        sql: ReturnType<typeof db>;
        groupId: string;
        sessionId: string;
        action: string;
        metadata: ReturnType<typeof requestMetadata>;
      }
    | undefined;
  try {
    const b = (await req.json()) as Record<string, any>;
    const action = typeof b.action === "string" ? b.action : "";
    const { sql, g, sid } = await context(req);
    const metadata = requestMetadata(req);
    if (mutationActions.has(action))
      failureScope = { sql, groupId: g.id, sessionId: sid, action, metadata };

    if (action === "audit-auth") {
      const secret = process.env.COMTRUA_AUDIT_PASSWORD;
      if (!secret || secret.length < 16)
        return NextResponse.json(
          { error: "Chưa cấu hình COMTRUA_AUDIT_PASSWORD (tối thiểu 16 ký tự)." },
          { status: 503 },
        );
      const supplied = z.string().max(500).parse(b.password || "");
      const a = Buffer.from(supplied);
      const expected = Buffer.from(secret);
      const valid = a.length === expected.length && timingSafeEqual(a, expected);
      await appendActivity(
        sql,
        g.id,
        sid,
        valid ? "audit-login" : "audit-login-rejected",
        null,
        { result: valid ? "success" : "rejected" },
        valid ? "success" : "rejected",
        metadata,
      );
      if (!valid)
        return NextResponse.json({ error: "Mật khẩu quản trị không đúng." }, { status: 401 });
      const jar = await cookies();
      jar.set("lunch-audit-admin", `${sid}.${auditSignature(sid, secret)}`, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        maxAge: 8 * 60 * 60,
      });
      return NextResponse.json({ ok: true });
    }
    if (action === "audit-logout") {
      await appendActivity(sql, g.id, sid, "audit-logout", null, {}, "success", metadata);
      (await cookies()).delete("lunch-audit-admin");
      return NextResponse.json({ ok: true });
    }
    if (action === "audit-list") {
      if (!hasAuditAccess(req, sid))
        return NextResponse.json(
          { error: "Cần đăng nhập quản trị để xem nhật ký chi tiết." },
          { status: 403 },
        );
      const offset = z.number().int().min(0).max(100000).parse(b.offset ?? 0);
      const logs = await sql`SELECT id,action,subject_id,changes,outcome,actor_label,ip_address,device_label,created_at
        FROM activity_logs WHERE group_id=${g.id} ORDER BY created_at DESC,id DESC LIMIT 100 OFFSET ${offset}`;
      return NextResponse.json({ logs, hasMore: logs.length === 100 });
    }
    if (action === "logout") {
      await appendActivity(sql, g.id, sid, "session-logout", null, {}, "success", metadata);
      const jar = await cookies();
      jar.delete("lunch-session");
      jar.delete("lunch-audit-admin");
      return NextResponse.json({ ok: true });
    }
    const date = z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .parse(b.date);
    const result = await sql.begin(async (tx) => {
      await tx`SELECT id FROM groups WHERE id=${g.id} FOR UPDATE`;
      const [menu] =
        await tx`SELECT * FROM menus WHERE group_id=${g.id} AND date=${date}`;
      if (b.action === "schedule") {
        const weekStart = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(b.weekStart);
        const days = weekDates(weekStart);
        const assignments = await tx`SELECT a.id,to_char(a.pickup_date,'YYYY-MM-DD') AS pickup_date,a.member_id,a.paid,a.version,m.name,m.avatar
          FROM pickup_assignments a JOIN members m ON m.id=a.member_id AND m.group_id=a.group_id
          WHERE a.group_id=${g.id} AND a.pickup_date BETWEEN ${days[0]} AND ${days[6]}
          ORDER BY a.pickup_date,m.name,a.id`;
        if (!b.monthStart) return { assignments };
        const month = z.string().regex(/^\d{4}-\d{2}-01$/).parse(b.monthStart);
        return { assignments, meals: await readMealMonth(tx, g.id, month) };
      }
      if (b.action === "state") {
        const [settings] =
          await tx`SELECT value FROM settings WHERE group_id=${g.id}`;
        const members =
          await tx`WITH pickup_events AS (
            SELECT a.member_id,a.pickup_date AS event_date,0 AS source_priority
            FROM pickup_assignments a
            WHERE a.group_id=${g.id}
              AND a.pickup_date <= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
            UNION ALL
            SELECT p.member_id,me.date AS event_date,1 AS source_priority
            FROM pickup_history p
            JOIN menus me ON me.id=p.menu_id
            WHERE me.group_id=${g.id}
              AND me.date <= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
          ), deduplicated AS (
            SELECT member_id,event_date,
              row_number() OVER (PARTITION BY member_id,event_date ORDER BY source_priority) AS row_num
            FROM pickup_events
          ), trip_counts AS (
            SELECT member_id,count(*)::int AS trips
            FROM deduplicated WHERE row_num=1 GROUP BY member_id
          )
          SELECT m.*,coalesce(t.trips,0)::int AS trips
          FROM members m LEFT JOIN trip_counts t ON t.member_id=m.id
          WHERE m.group_id=${g.id} ORDER BY m.name`;
        const items = menu
          ? await tx`SELECT * FROM menu_items WHERE menu_id=${menu.id} AND active ORDER BY position`
          : [];
        const dishCatalog =
          await tx`SELECT id,name,category,price,standalone,image_url FROM dish_catalog WHERE group_id=${g.id} ORDER BY name`;
        const orders = menu
          ? await tx`SELECT o.id,o.member_id,o.portions,o.paid,o.late,o.created_at,m.name,true AS editable FROM orders o JOIN members m ON m.id=o.member_id WHERE menu_id=${menu.id} ORDER BY o.created_at`
          : [];
        const history =
          await tx`WITH pickup_events AS (
            SELECT a.id::text AS id,a.member_id,a.pickup_date AS date,0 AS source_priority
            FROM pickup_assignments a
            WHERE a.group_id=${g.id}
              AND a.pickup_date <= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
            UNION ALL
            SELECT p.id::text AS id,p.member_id,me.date,1 AS source_priority
            FROM pickup_history p
            JOIN menus me ON me.id=p.menu_id
            WHERE me.group_id=${g.id}
              AND me.date <= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
          ), deduplicated AS (
            SELECT id,member_id,date,
              row_number() OVER (PARTITION BY member_id,date ORDER BY source_priority) AS row_num
            FROM pickup_events
          )
          SELECT d.id,d.member_id,d.date,m.name,
            CASE WHEN d.id IN (SELECT a.id::text FROM pickup_assignments a WHERE a.group_id=${g.id})
              THEN 'assignment' ELSE 'legacy' END AS source
          FROM deduplicated d JOIN members m ON m.id=d.member_id
          WHERE d.row_num=1
          ORDER BY d.date DESC,m.name,d.id`;
        const reports =
          await tx`SELECT me.date,m.name,o.portions,o.paid FROM orders o JOIN menus me ON me.id=o.menu_id JOIN members m ON m.id=o.member_id WHERE me.group_id=${g.id} ORDER BY me.date DESC LIMIT 5000`;
        return {
          group: { id: g.id, name: "CƠM TRƯA 365" },
          settings: settings.value,
          admin: true,
          auditAdmin: hasAuditAccess(req, sid),
          members,
          menu,
          items,
          orders,
          history,
          reports,
          dishCatalog,
        };
      }
      if (b.action === "delete-dish-image" || b.action === "dish-image") {
        const name = str.parse(b.name);
        const nameKey = fold(name);
        const imageUrl =
          b.action === "delete-dish-image"
            ? null
            : z
                .string()
                .max(2000000)
                .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/)
                .parse(b.image_url);
        await tx`INSERT INTO dish_catalog(group_id,name,name_key,image_url) VALUES(${g.id},${name},${nameKey},${imageUrl}) ON CONFLICT(group_id,name_key) DO UPDATE SET image_url=excluded.image_url,updated_at=now()`;
        const matching =
          await tx`SELECT mi.id,mi.name FROM menu_items mi JOIN menus me ON me.id=mi.menu_id WHERE me.group_id=${g.id}`;
        for (const item of matching.filter(
          (item) => fold(item.name) === nameKey,
        ))
          await tx`UPDATE menu_items SET image_url=${imageUrl} WHERE id=${item.id}`;
      } else if (b.action === "members") {
        const names = z.array(str).max(100).parse(b.names);
        const existing =
          await tx`SELECT id,name FROM members WHERE group_id=${g.id}`;
        const incomingKeys = new Set<string>();
        for (const name of names) {
          if (memberNameConflict(name, existing))
            throw Error(`Tên thành viên “${name}” đã tồn tại, kể cả hồ sơ đang tạm ẩn.`);
          const identity = memberIdentityKey(name);
          if (incomingKeys.has(identity))
            throw Error(`Tên thành viên “${name}” bị lặp trong danh sách vừa nhập.`);
          incomingKeys.add(identity);
          await tx`INSERT INTO members(group_id,name) VALUES(${g.id},${name}) ON CONFLICT DO NOTHING`;
        }
      } else if (b.action === "member") {
        const id = uuid.parse(b.id);
        const name = str.parse(b.name);
        const [current] =
          await tx`SELECT id,name FROM members WHERE id=${id} AND group_id=${g.id}`;
        if (!current) throw Error("Không tìm thấy thành viên");
        const existing =
          await tx`SELECT id,name FROM members WHERE group_id=${g.id}`;
        if (
          memberIdentityKey(current.name) !== memberIdentityKey(name) &&
          memberNameConflict(name, existing, id)
        )
          throw Error(`Tên thành viên “${name}” đã thuộc về một hồ sơ khác.`);
        await tx`UPDATE members SET active=${!!b.active},eligible=${!!b.eligible},name=${str.parse(b.name)},avatar=${z
          .string()
          .trim()
          .max(3)
          .parse(
            b.avatar || "",
          )} WHERE id=${id} AND group_id=${g.id}`;
      } else if (
        b.action === "pickup-add" ||
        b.action === "pickup-remove" ||
        b.action === "pickup-paid"
      ) {
        const pickupDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(b.pickupDate);
        const memberId = uuid.parse(b.memberId);
        const assignmentId = b.id ? uuid.parse(b.id) : undefined;
        const [person] = await tx`SELECT id FROM members WHERE id=${memberId} AND group_id=${g.id} AND active`;
        if (b.action === "pickup-add") {
          if (!person) throw Error("Chỉ thành viên đang hoạt động mới được phân công.");
          const [inserted] = await tx`INSERT INTO pickup_assignments(group_id,pickup_date,member_id,created_by,updated_by)
            VALUES(${g.id},${pickupDate},${memberId},${sid},${sid})
            ON CONFLICT(group_id,pickup_date,member_id) DO NOTHING
            RETURNING id`;
          if (!inserted) throw Error("Người này đã được phân công trong ngày; lịch đã được tải lại.");
        } else {
          if (!assignmentId) throw Error("Thiếu mã phân công.");
          const version = z.number().int().min(1).parse(b.version);
          if (b.action === "pickup-remove") {
            const [deleted] = await tx`DELETE FROM pickup_assignments
              WHERE id=${assignmentId} AND group_id=${g.id} AND pickup_date=${pickupDate} AND member_id=${memberId} AND version=${version}
              RETURNING id`;
            if (!deleted) throw Error("Lịch đã thay đổi trên thiết bị khác; đã tải lại, vui lòng thử lại.");
          } else {
            const paid = z.boolean().parse(b.paid);
            const [updated] = await tx`UPDATE pickup_assignments SET paid=${paid},version=version+1,updated_by=${sid},updated_at=now()
              WHERE id=${assignmentId} AND group_id=${g.id} AND pickup_date=${pickupDate} AND member_id=${memberId} AND version=${version}
              RETURNING id`;
            if (!updated) throw Error("Lịch đã thay đổi trên thiết bị khác; đã tải lại, vui lòng thử lại.");
          }
        }
      }
      else if (b.action === "settings") {
        const v = z
          .object({
            price: z.number().int().min(0).max(10000000),
            cutoff: z.string().regex(/^\d{2}:\d{2}$/),
            maxItems: z.number().int().min(1).max(20),
            payment: z.boolean(),
          })
          .parse(b.value);
        await tx`UPDATE settings SET value=${tx.json(v)} WHERE group_id=${g.id}`;
        await tx`UPDATE menus SET price=${v.price}, updated_at=now()
          WHERE group_id=${g.id}
            AND date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
            AND NOT EXISTS (SELECT 1 FROM orders WHERE orders.menu_id=menus.id)`;
      } else if (b.action === "dish-catalog") {
        const dishes = z
          .array(
            z.object({
              name: str,
              category: str,
              price: z.number().int().min(0).nullable(),
              standalone: z.boolean(),
              image_url: z.string().max(4000000).nullable(),
            }),
          )
          .max(500)
          .parse(b.dishes);
        for (const dish of dishes)
          await tx`INSERT INTO dish_catalog(group_id,name,name_key,category,price,standalone,image_url,updated_at)
            VALUES(${g.id},${dish.name},${fold(dish.name)},${dish.category},${dish.price},${dish.standalone},${dish.image_url},now())
            ON CONFLICT(group_id,name_key) DO UPDATE SET name=excluded.name,category=excluded.category,price=excluded.price,standalone=excluded.standalone,image_url=excluded.image_url,updated_at=now()`;
        const currentItems = await tx`SELECT mi.id,mi.name FROM menu_items mi
          JOIN menus me ON me.id=mi.menu_id
          WHERE me.group_id=${g.id} AND me.date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;
        for (const dish of dishes) {
          for (const current of currentItems.filter((item) => fold(item.name) === fold(dish.name)))
            await tx`UPDATE menu_items SET category=${dish.category},price=${dish.price},standalone=${dish.standalone},image_url=${dish.image_url}
              WHERE id=${current.id}`;
        }
      } else if (b.action === "menu") {
        const items = z
          .array(
            z.object({
              id: uuid.optional(),
              name: str,
              category: str,
              price: z.number().int().min(0).nullable(),
              sold_out: z.boolean(),
              standalone: z.boolean().default(false),
              image_url: z.string().max(4000000).nullable().default(null),
            }),
          )
          .min(1)
          .max(100)
          .parse(b.items);
        const knownDishes =
          await tx`SELECT name_key,category,price,standalone,image_url FROM dish_catalog WHERE group_id=${g.id}`;
        const resolvedItems = items.map((item) => {
          const known = knownDishes.find(
            (dish) => dish.name_key === fold(item.name),
          );
          return known
            ? {
                ...item,
                category: item.id ? item.category : (known.category || item.category),
                price: item.price ?? known.price,
                standalone: item.id ? item.standalone : (known.standalone || item.standalone),
                image_url: item.id
                  ? item.image_url
                  : (item.image_url ?? known.image_url),
              }
            : item;
        });
        const price = z.number().int().min(0).max(10000000).parse(b.price);
        const cutoff = z
          .string()
          .regex(/^\d{2}:\d{2}$/)
          .parse(b.cutoff);
        let id = menu?.id;
        if (menu) {
          await tx`INSERT INTO menu_revisions(menu_id,content) SELECT ${id},coalesce(jsonb_agg(menu_items),'[]') FROM menu_items WHERE menu_id=${id}`;
          await tx`UPDATE menu_items SET active=false WHERE menu_id=${id}`;
          await tx`UPDATE menus SET price=${price},cutoff=${date + "T" + cutoff + ":00+07:00"} WHERE id=${id}`;
        } else {
          const [v] =
            await tx`INSERT INTO menus(group_id,date,price,cutoff) VALUES(${g.id},${date},${price},${date + "T" + cutoff + ":00+07:00"}) ON CONFLICT(group_id,date) DO UPDATE SET updated_at=now() RETURNING id`;
          id = v.id;
        }
        for (const item of resolvedItems)
          await tx`INSERT INTO dish_catalog(group_id,name,name_key,category,price,standalone,image_url,updated_at)
            VALUES(${g.id},${item.name},${fold(item.name)},${item.category},${item.price},${item.standalone},${item.image_url},now())
            ON CONFLICT(group_id,name_key) DO UPDATE SET name=excluded.name,category=excluded.category,price=excluded.price,standalone=excluded.standalone,image_url=excluded.image_url,updated_at=now()`;
        for (const [i, item] of resolvedItems.entries())
          if (item.id)
            await tx`UPDATE menu_items SET name=${item.name},category=${item.category},price=${item.price},sold_out=${item.sold_out},standalone=${item.standalone},image_url=${item.image_url},position=${i + 1},active=true WHERE id=${item.id} AND menu_id=${id}`;
          else
            await tx`INSERT INTO menu_items(menu_id,name,category,position,price,sold_out,standalone,image_url) VALUES(${id},${item.name},${item.category},${i + 1},${item.price},${item.sold_out},${item.standalone},${item.image_url})`;
      } else {
        if (!menu) throw Error("Chưa có thực đơn");
        if (b.action === "delete-order") {
          const [deleted] =
            await tx`DELETE FROM orders WHERE id=${uuid.parse(b.id)} AND menu_id=${menu.id} RETURNING id`;
          if (!deleted) throw Error("Không tìm thấy suất cơm");
        } else if (b.action === "order" || b.action === "cancel") {
          if (menu.status !== "open") throw Error("Đơn hôm nay đã được chốt");
          const member = uuid.parse(b.member);
          const [m] =
            await tx`SELECT id FROM members WHERE id=${member} AND group_id=${g.id} AND active`;
          if (!m) throw Error("Thành viên không hợp lệ");
          if (b.action === "cancel")
            await tx`DELETE FROM orders WHERE menu_id=${menu.id} AND member_id=${member}`;
          else {
            const portions = z
              .array(
                z.object({
                  items: z.array(uuid).min(1).max(20),
                  names: z.array(z.string().max(200)).max(20).optional(),
                  quantity: z.number().int().min(1).max(100),
                  note: z.string().max(500),
                }),
              )
              .min(1)
              .max(30)
              .parse(b.portions);
            const [settings] =
              await tx`SELECT value FROM settings WHERE group_id=${g.id}`;
            const available =
              await tx`SELECT * FROM menu_items WHERE menu_id=${menu.id} AND active AND NOT sold_out`;
            // A menu edit may replace item rows while another browser still
            // has an older cart. Rebind stale IDs by the submitted item name
            // only when there is one current, available match.
            const currentPortions = portions.map((portion) => ({
              ...portion,
              items: portion.items.map((id, index) => {
                if (available.some((item) => item.id === id)) return id;
                const name = portion.names?.[index];
                if (!name) return id;
                const matches = available.filter(
                  (item) => fold(item.name) === fold(name),
                );
                return matches.length === 1 ? matches[0].id : id;
              }),
            }));
            const priced = currentPortions.map((p) => {
              if (
                new Set(p.items).size !== p.items.length ||
                p.items.length > settings.value.maxItems
              )
                throw Error("Số món vượt giới hạn");
              const chosen = p.items.map((id) =>
                available.find((i) => i.id === id),
              );
              if (chosen.some((i) => !i)) throw Error("Món không còn phục vụ");
              return {
                ...p,
                price: portionPrice(
                  menu.price,
                  chosen.map((item) => ({
                    price: item!.price,
                    standalone: item!.standalone,
                  })),
                ),
                names: chosen.map((i) => i!.name),
              };
            });
            const late = new Date(menu.cutoff).getTime() <= Date.now();
            const [o] =
              await tx`INSERT INTO orders(menu_id,member_id,session_id,portions,late) VALUES(${menu.id},${member},${sid},${tx.json(priced)},${late}) ON CONFLICT(menu_id,member_id) DO UPDATE SET portions=excluded.portions,session_id=excluded.session_id,late=orders.late OR excluded.late,updated_at=now() RETURNING id`;
            await tx`DELETE FROM order_portions WHERE order_id=${o.id}`;
            for (const p of priced) {
              const [v] =
                await tx`INSERT INTO order_portions(order_id,quantity,price,note) VALUES(${o.id},${p.quantity},${p.price},${p.note}) RETURNING id`;
              for (const [i, itemId] of p.items.entries())
                await tx`INSERT INTO order_portion_items(portion_id,item_id,name) VALUES(${v.id},${itemId},${p.names?.[i] || ""})`;
            }
          }
        } else if (b.action === "status") {
          const nextStatus = z
            .enum([
              "open",
              "closed",
              "sent",
              "picking",
              "received",
              "completed",
            ])
            .parse(b.status);
          if (nextStatus === "open")
            await tx`UPDATE menus SET status='open',cutoff=CASE WHEN cutoff<=now() THEN now()+interval '1 hour' ELSE cutoff END,updated_at=now() WHERE id=${menu.id}`;
          else
            await tx`UPDATE menus SET status=${nextStatus},updated_at=now() WHERE id=${menu.id}`;
        } else if (b.action === "paid") {
          const [o] =
            await tx`UPDATE orders SET paid=${!!b.paid} WHERE id=${uuid.parse(b.id)} AND menu_id=${menu.id} RETURNING id`;
          if (!o) throw Error("Không tìm thấy đơn");
          await tx`INSERT INTO payments(order_id,paid,confirmed_by) VALUES(${o.id},${!!b.paid},${sid})`;
        } else throw Error("Thao tác không hợp lệ");
      }
      const subjectId =
        b.action === "settings"
          ? "settings"
          : b.action === "members"
            ? "members"
            : b.action === "menu"
              ? (typeof b.date === "string" ? b.date.slice(0, 20) : null)
              : b.action === "dish-image" || b.action === "delete-dish-image"
                ? (typeof b.name === "string" ? b.name.slice(0, 200) : null)
          : typeof b.id === "string"
            ? b.id.slice(0, 200)
            : typeof b.member === "string"
              ? b.member.slice(0, 200)
              : typeof b.memberId === "string"
                ? b.memberId.slice(0, 200)
                : typeof b.date === "string"
                  ? b.date.slice(0, 20)
                  : null;
      await appendActivity(
        tx,
        g.id,
        sid,
        b.action,
        subjectId,
        auditChanges(b.action, b),
        "success",
        metadata,
      );
      return { ok: true };
    });
    return NextResponse.json(result);
  } catch (e) {
    if (failureScope) {
      try {
        await appendActivity(
          failureScope.sql,
          failureScope.groupId,
          failureScope.sessionId,
          failureScope.action,
          null,
          { result: "Request rejected" },
          "rejected",
          failureScope.metadata,
        );
      } catch (auditError) {
        console.error("Không ghi được audit log cho request lỗi", auditError);
      }
    }
    console.error(e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không thể xử lý yêu cầu" },
      { status: 400 },
    );
  }
}
