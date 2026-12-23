import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { db } from "../../../lib/db";
import { fold } from "../../../lib/domain";
import { memberIdentityKey, memberNameConflict } from "../../../lib/members";

const uuid = z.uuid();
const str = z.string().trim().min(1).max(200);
async function context() {
  const sql = db();
  const [created] =
    await sql`INSERT INTO groups(name,access_hash,admin_hash) VALUES('CƠM TRƯA 365',gen_random_uuid()::text,gen_random_uuid()::text) ON CONFLICT DO NOTHING RETURNING id`;
  const [g] = created
    ? [created]
    : await sql`SELECT id,name FROM groups ORDER BY created_at LIMIT 1`;
  const jar = await cookies();
  let sid = jar.get("lunch-session")?.value || "";
  if (!sid || !uuid.safeParse(sid).success) {
    const [s] =
      await sql`INSERT INTO sessions(group_id,admin) VALUES(${g.id},true) RETURNING id`;
    sid = s.id;
    jar.set("lunch-session", sid, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 2592000,
    });
  }
  await sql`INSERT INTO settings(group_id) VALUES(${g.id}) ON CONFLICT(group_id) DO NOTHING`;
  return { sql, g, sid };
}
export async function POST(req: NextRequest) {
  try {
    const b = await req.json();
    const { sql, g, sid } = await context();
    const date = z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .parse(b.date);
    const result = await sql.begin(async (tx) => {
      await tx`SELECT id FROM groups WHERE id=${g.id} FOR UPDATE`;
      const [menu] =
        await tx`SELECT * FROM menus WHERE group_id=${g.id} AND date=${date}`;
      if (b.action === "state") {
        const [settings] =
          await tx`SELECT value FROM settings WHERE group_id=${g.id}`;
        const members =
          await tx`SELECT m.*,count(p.id)::int AS trips FROM members m LEFT JOIN pickup_history p ON p.member_id=m.id WHERE m.group_id=${g.id} GROUP BY m.id ORDER BY m.name`;
        const items = menu
          ? await tx`SELECT * FROM menu_items WHERE menu_id=${menu.id} AND active ORDER BY position`
          : [];
        const dishCatalog =
          await tx`SELECT id,name,category,price,standalone,image_url FROM dish_catalog WHERE group_id=${g.id} ORDER BY name`;
        const orders = menu
          ? await tx`SELECT o.id,o.member_id,o.portions,o.paid,o.late,o.created_at,m.name,true AS editable FROM orders o JOIN members m ON m.id=o.member_id WHERE menu_id=${menu.id} ORDER BY o.created_at`
          : [];
        const history =
          await tx`SELECT p.*,m.name,me.date FROM pickup_history p JOIN members m ON m.id=p.member_id JOIN menus me ON me.id=p.menu_id WHERE me.group_id=${g.id} ORDER BY me.date DESC LIMIT 100`;
        const reports =
          await tx`SELECT me.date,m.name,o.portions,o.paid FROM orders o JOIN menus me ON me.id=o.menu_id JOIN members m ON m.id=o.member_id WHERE me.group_id=${g.id} ORDER BY me.date DESC LIMIT 5000`;
        return {
          group: { id: g.id, name: "CƠM TRƯA 365" },
          settings: settings.value,
          admin: true,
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
        for (const dish of dishes)
          await tx`UPDATE menu_items SET category=${dish.category},price=${dish.price},standalone=${dish.standalone},image_url=${dish.image_url}
            WHERE lower(name)=lower(${dish.name}) AND menu_id IN (SELECT id FROM menus WHERE group_id=${g.id} AND date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)`;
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
                category: known.category || item.category,
                price: item.price ?? known.price,
                standalone: known.standalone || item.standalone,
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
            const chosenSets = currentPortions.map((p) =>
              p.items.map((id) => available.find((i) => i.id === id)),
            );
            const hasStandalone = chosenSets.some((set) =>
              set.some((item) => item?.standalone),
            );
            const hasMeal = chosenSets.some((set) =>
              set.some((item) => item && !item.standalone),
            );
            if (hasStandalone && hasMeal)
              throw Error(
                "Món mua lẻ không thể gọi chung với món trong suất cơm.",
              );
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
              if (chosen.some((i) => i!.standalone) && chosen.length > 1)
                throw Error("Món mua lẻ không thể ghép thành suất cơm.");
              const standalone = chosen[0]!.standalone;
              return {
                ...p,
                price: standalone
                  ? chosen[0]!.price || menu.price
                  : Math.max(menu.price, ...chosen.map((i) => i!.price || 0)),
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
        } else if (b.action === "spin") {
          if (
            menu.status === "open" &&
            new Date(menu.cutoff).getTime() > Date.now()
          )
            throw Error("Hãy chốt đơn trước khi quay");
          const excluded = z.array(uuid).parse(b.excluded || []);
          const pool =
            await tx`SELECT m.id,m.name,count(p.id)::int AS trips,coalesce(bool_or(o.late),false) AS late FROM members m LEFT JOIN pickup_history p ON p.member_id=m.id LEFT JOIN orders o ON o.member_id=m.id AND o.menu_id=${menu.id} WHERE m.group_id=${g.id} AND m.active AND m.eligible AND m.id IN(SELECT member_id FROM orders WHERE menu_id=${menu.id}) GROUP BY m.id`;
          const candidates = pool.filter((m) => !excluded.includes(m.id));
          if (!candidates.length) throw Error("Không có ứng viên hợp lệ");
          const min = Math.min(...candidates.map((m) => m.trips));
          const fair = candidates.filter((m) => m.trips === min);
          const weighted = fair.flatMap((candidate) =>
            Array.from({ length: candidate.late ? 3 : 1 }, () => candidate),
          );
          const winner = weighted[randomInt(weighted.length)];
          const [spin] =
            await tx`INSERT INTO spin_history(menu_id,member_id,candidates,reason) VALUES(${menu.id},${winner.id},${tx.json(candidates)},${z
              .string()
              .max(500)
              .parse(b.reason || "")}) RETURNING id`;
          return { spin: spin.id, winner, candidates };
        } else if (b.action === "confirm") {
          const [spin] =
            await tx`SELECT * FROM spin_history WHERE id=${uuid.parse(b.spin)} AND menu_id=${menu.id}`;
          if (!spin) throw Error("Kết quả không hợp lệ");
          await tx`INSERT INTO pickup_history(menu_id,spin_id,member_id,confirmed_by) VALUES(${menu.id},${spin.id},${spin.member_id},${sid}) ON CONFLICT(menu_id) DO NOTHING`;
        } else throw Error("Thao tác không hợp lệ");
      }
      await tx`INSERT INTO activity_logs(group_id,session_id,action) VALUES(${g.id},${sid},${b.action})`;
      return { ok: true };
    });
    return NextResponse.json(result);
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không thể xử lý yêu cầu" },
      { status: 400 },
    );
  }
}
