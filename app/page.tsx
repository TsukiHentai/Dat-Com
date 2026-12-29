"use client";
import Link from "next/link";
import { startTransition, useState, useEffect, useCallback, useRef } from "react";
import {
  Utensils,
  ClipboardList,
  CalendarDays,
  History,
  Activity,
  Settings,
  Plus,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  CircleCheck,
  CircleAlert,
  Info,
  TriangleAlert,
  Trash2,
  LockKeyhole,
  ArrowRight,
  Sun,
  Moon,
  Users,
  Leaf,
  Copy,
  Search,
  LogOut,
  BarChart3,
  ShoppingBag,
} from "lucide-react";
import {
  parseMenu,
  today,
  fold,
  totals,
  message,
  categories,
  portionPrice,
  portionKey,
  Portion,
} from "@/lib/domain";
import {
  duplicateOrderedMemberNames,
  matchesMemberSearch,
  uniqueMemberChoices,
} from "@/lib/members";
import { monthStart, shiftIsoDate, startOfVietnamWeek, vietnamDate, weekDates, type MonthlyMeals } from "@/lib/calendar";
import { DatePicker, MealCalendar, PickupPicker } from "./calendars";
type Item = {
  id?: string;
  name: string;
  category: string;
  price: number | null;
  sold_out: boolean;
  standalone: boolean;
  image_url: string | null;
};
type Member = {
  id: string;
  name: string;
  avatar?: string | null;
  active: boolean;
  eligible: boolean;
  trips: number;
};
type Order = {
  id: string;
  member_id: string;
  name: string;
  portions: Portion[];
  paid: boolean;
  late?: boolean;
  editable: boolean;
};
type PickupAssignment = {
  id: string;
  pickup_date: string;
  member_id: string;
  name: string;
  avatar?: string | null;
  paid: boolean;
  version: number;
};
type AuditLog = {
  id: string;
  action: string;
  subject_id: string | null;
  changes: Record<string, unknown>;
  outcome: "success" | "rejected";
  actor_label: string;
  ip_address: string | null;
  device_label: string;
  created_at: string;
};
type ToastKind = "success" | "error" | "warning" | "info";
type ToastNotice = { id: number; message: string; kind: ToastKind };
type State = {
  admin: boolean;
  auditAdmin: boolean;
  group: { id: string; name: string };
  settings: {
    price: number;
    cutoff: string;
    maxItems: number;
    payment: boolean;
  };
  members: Member[];
  menu: null | { id: string; price: number; cutoff: string; status: string };
  items: Item[];
  orders: Order[];
  history: { id: string; date: string; name: string; source?: "assignment" | "legacy" }[];
  reports: (Order & { date: string })[];
  dishCatalog: {
    id: string;
    name: string;
    category: string;
    price: number | null;
    standalone: boolean;
    image_url: string | null;
  }[];
};
const money = (v: number) => v.toLocaleString("vi-VN") + "đ";
const tabs = [
  ["Đặt cơm", Utensils],
  ["Menu hôm nay", ClipboardList],
  ["Đơn hôm nay", ClipboardList],
  ["Lịch lấy cơm", CalendarDays],
  ["Lịch sử", History],
  ["Nhật ký", Activity],
  ["Thêm", Settings],
] as const;
const menuCategoryOrder: Record<string, number> = {
  "Món chính": 0,
  "Món rau": 1,
  "Món canh": 2,
  "Món khác": 3,
  "Món phụ": 4,
  "Tráng miệng": 5,
};
const sortMenuItems = <T extends { category: string; standalone: boolean }>(
  items: T[],
) =>
  [...items].sort(
    (a, b) =>
      (a.standalone ? 99 : (menuCategoryOrder[a.category] ?? 6)) -
      (b.standalone ? 99 : (menuCategoryOrder[b.category] ?? 6)),
  );

function OrderBanner({ menu, defaultCutoff, busy, onReopen }: {
  menu: State["menu"];
  defaultCutoff: string;
  busy: boolean;
  onReopen: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const cutoff = menu ? new Date(menu.cutoff) : null;
  const remaining = cutoff ? cutoff.getTime() - now : 0;
  const open = menu?.status === "open";
  const counting = open && remaining > 0;

  useEffect(() => {
    if (!counting) return;
    // Only the displayed minute and the cutoff itself need a clock update.
    const delay = Math.min(remaining, (remaining % 60000) + 1);
    const clock = window.setTimeout(() => setNow(Date.now()), delay);
    return () => window.clearTimeout(clock);
  }, [counting, remaining]);

  return (
    <>
      <section className="banner">
        <div>
          <span className="pill">
            {!open
              ? "Đã đóng đăng ký"
              : counting
                ? "● Đang nhận đăng ký"
                : "⚠ Đã quá giờ chốt · vẫn nhận đơn"}
          </span>
          <h2>Một bữa trưa ngon đang chờ bạn 🍱</h2>
          <p>Chọn món yêu thích, phần còn lại để Cơm Trưa 365 lo!</p>
        </div>
        <div className="deadline">
          <small>THỜI GIAN CÒN LẠI</small>
          <strong>
            {counting
              ? `${String(Math.floor(remaining / 3600000)).padStart(2, "0")} : ${Math.floor(remaining / 60000) % 60}`
              : "— : —"}
          </strong>
          <span>
            Chốt đơn lúc{" "}
            {cutoff
              ? cutoff.toLocaleTimeString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : defaultCutoff}
          </span>
          {menu && !open && (
            <button className="reopen-button" disabled={busy} onClick={onReopen}>
              Mở lại thêm 1 giờ
            </button>
          )}
        </div>
      </section>
      {open && !counting && (
        <div className="late-warning" role="status">
          ⚠ Bạn vẫn có thể đặt cơm, nhưng đơn sau giờ chốt sẽ làm
          tăng xác suất được chọn đi mua cơm.
        </div>
      )}
    </>
  );
}

export default function Home() {
  const [date, setDate] = useState(today()),
    [tab, setTab] = useState("Đặt cơm"),
    [data, setData] = useState<State | null>(null),
    [error, setError] = useState(""),
    [toast, setToast] = useState<ToastNotice | null>(null),
    [toastVisible, setToastVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [dark, setDark] = useState(false);
  const [member, setMember] = useState(""),
    [memberSearch, setMemberSearch] = useState(""),
    [memberPickerOpen, setMemberPickerOpen] = useState(false),
    [memberPickerIndex, setMemberPickerIndex] = useState(0),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("Tất cả");
  const [selected, setSelected] = useState<string[]>([]),
    [quantity, setQuantity] = useState(1),
    [note, setNote] = useState(""),
    [cart, setCart] = useState<Portion[]>([]);
  const [raw, setRaw] = useState(""),
    [draft, setDraft] = useState<Item[]>([]),
    [price, setPrice] = useState(40000),
    [cutoff, setCutoff] = useState("10:30"),
    [names, setNames] = useState("");
  const [scheduleWeekStart, setScheduleWeekStart] = useState(() => startOfVietnamWeek(today()));
  const [scheduleMonth, setScheduleMonth] = useState(() => monthStart(date));
  const [schedule, setSchedule] = useState<{
    week: string; month: string; assignments: PickupAssignment[]; meals: MonthlyMeals;
  }>();
  const scheduleRequest = useRef(0);
  const assignments = schedule?.week === scheduleWeekStart ? schedule.assignments : [];
  const [auditStatus, setAuditStatus] = useState<"unknown" | "locked" | "unconfigured" | "unlocked">("unknown");
  const [auditPassword, setAuditPassword] = useState("");
  const [auditError, setAuditError] = useState("");
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditHasMore, setAuditHasMore] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const dateRef = useRef(date);
  const previousItemsRef = useRef<Item[]>([]);
  const catalogDirtyRef = useRef(false);
  const toastRef = useRef<ToastNotice | null>(null);
  const toastSequenceRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastExitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const standaloneWarningShownRef = useRef(false);
  function notify(message: string, kind: ToastKind = "info") {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    if (toastExitTimerRef.current) clearTimeout(toastExitTimerRef.current);
    const next = { id: ++toastSequenceRef.current, message, kind };
    toastRef.current = next;
    setToast(next);
    setToastVisible(true);
    toastTimerRef.current = setTimeout(() => {
      if (toastRef.current?.id !== next.id) return;
      setToastVisible(false);
      toastExitTimerRef.current = setTimeout(() => {
        setToast((current) => {
          if (current?.id !== next.id) return current;
          toastRef.current = null;
          return null;
        });
      }, 240);
    }, 4800);
  }
  function dismissToast() {
    const current = toastRef.current;
    if (!current) return;
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    if (toastExitTimerRef.current) clearTimeout(toastExitTimerRef.current);
    setToastVisible(false);
    toastExitTimerRef.current = setTimeout(() => {
      setToast((visible) => {
        if (visible?.id !== current.id) return visible;
        toastRef.current = null;
        return null;
      });
    }, 240);
  }
  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (toastExitTimerRef.current) clearTimeout(toastExitTimerRef.current);
    },
    [],
  );
  useEffect(() => {
    dateRef.current = date;
  }, [date]);
  useEffect(() => {
    const previous = previousItemsRef.current;
    const current = data?.items ?? [];
    if (previous.length && (
      previous.length !== current.length ||
      previous.some((item, i) => item.id !== current[i].id || item.sold_out !== current[i].sold_out)
    )) {
      const available = current.filter((item) => !item.sold_out);
      const remap = (id: string) => {
        if (available.some((item) => item.id === id)) return id;
        const oldItem = previous.find((item) => item.id === id);
        if (!oldItem) return null;
        const matches = available.filter(
          (item) => fold(item.name) === fold(oldItem.name),
        );
        return matches.length === 1 ? matches[0].id || null : null;
      };
      setSelected((items) =>
        items.flatMap((id) => {
          const next = remap(id);
          return next ? [next] : [];
        }),
      );
      setCart((portions) =>
        portions.flatMap((portion) => {
          const items = portion.items.flatMap((id) => {
            const next = remap(id);
            return next ? [next] : [];
          });
          return items.length ? [{ ...portion, items }] : [];
        }),
      );
    }
    previousItemsRef.current = current;
  }, [data?.items]);
  const api = useCallback(
    async (action: string, body: object = {}) => {
      const r = await fetch("/api/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, date, ...body }),
      });
      const v = await r.json();
      if (!r.ok) throw Error(v.error);
      return v;
    },
    [date],
  );
  const refresh = useCallback(async () => {
    const requestedDate = date;
    try {
      const v = await api("state");
      if (dateRef.current !== requestedDate) return;
      setData((previous) =>
        previous
          ? {
              ...v,
              ...(catalogDirtyRef.current
                ? { dishCatalog: previous.dishCatalog }
                : {}),
              ...(document.activeElement?.closest("[data-settings]")
                ? { settings: previous.settings }
                : {}),
            }
          : v,
      );
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api, date]);
  const refreshSchedule = useCallback(async () => {
    const request = ++scheduleRequest.current;
    try {
      const result = await api("schedule", { weekStart: scheduleWeekStart, monthStart: scheduleMonth });
      if (request !== scheduleRequest.current) return;
      setSchedule({
        week: scheduleWeekStart, month: scheduleMonth,
        assignments: result.assignments, meals: result.meals,
      });
    } catch (e) {
      if (request === scheduleRequest.current) setError((e as Error).message);
    }
  }, [api, scheduleWeekStart, scheduleMonth]);
  const latestScheduleRefresh = useRef(refreshSchedule);
  const loadAudit = useCallback(
    async (offset = 0, append = false) => {
      setAuditLoading(true);
      try {
        const result = await api("audit-list", { offset });
        setAuditLogs((current) =>
          append ? [...current, ...(result.logs || [])] : result.logs || [],
        );
        setAuditHasMore(!!result.hasMore);
        setAuditStatus("unlocked");
        setAuditError("");
      } catch (e) {
        const errorMessage = (e as Error).message;
        setAuditStatus(
          errorMessage.includes("COMTRUA_AUDIT_PASSWORD")
            ? "unconfigured"
            : "locked",
        );
        setAuditError(errorMessage);
        setAuditLogs([]);
        setAuditHasMore(false);
      } finally {
        setAuditLoading(false);
      }
    },
    [api],
  );
  useEffect(() => {
    scheduleRequest.current++;
    latestScheduleRefresh.current = refreshSchedule;
    if (tab !== "Lịch lấy cơm") return;
    let stopped = false;
    async function poll() {
      await refreshSchedule();
      if (!stopped) timer = window.setTimeout(poll, 4000);
    }
    let timer = window.setTimeout(poll, 0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [tab, refreshSchedule]);
  useEffect(() => {
    if (tab !== "Nhật ký" || auditStatus !== "unknown") return;
    const initial = window.setTimeout(() => void loadAudit(), 0);
    return () => window.clearTimeout(initial);
  }, [tab, auditStatus, loadAudit]);
  useEffect(() => {
    const saved = localStorage.getItem("member");
    if (saved) queueMicrotask(() => setMember(saved));
    queueMicrotask(() => void refresh());
    const timer = setInterval(() => void refresh(), 4000);
    return () => {
      clearInterval(timer);
    };
  }, [refresh]);
  useEffect(() => {
    if ("serviceWorker" in navigator)
      void navigator.serviceWorker.register("/sw.js");
  }, []);
  async function run(
    action: string,
    body: object = {},
    success = "Đã lưu thành công",
  ) {
    setBusy(true);
    try {
      const result = await api(action, body);
      await refresh();
      notify(success, "success");
      return result;
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function updateSchedule(
    action: "pickup-add" | "pickup-remove" | "pickup-paid",
    body: Record<string, unknown>,
    success: string,
  ) {
    setBusy(true);
    try {
      await api(action, body);
      notify(success, "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      await latestScheduleRefresh.current();
      setBusy(false);
    }
  }
  async function unlockAudit() {
    setAuditLoading(true);
    setAuditError("");
    try {
      await api("audit-auth", { password: auditPassword });
      setAuditPassword("");
      setAuditStatus("unlocked");
      await loadAudit();
    } catch (e) {
      const errorMessage = (e as Error).message;
      setAuditStatus(
        errorMessage.includes("COMTRUA_AUDIT_PASSWORD")
          ? "unconfigured"
          : "locked",
      );
      setAuditError(errorMessage);
      notify(errorMessage, "error");
    } finally {
      setAuditLoading(false);
    }
  }
  async function saveDishCatalog() {
    if (!data) return;
    setBusy(true);
    try {
      await api("dish-catalog", { dishes: data.dishCatalog });
      catalogDirtyRef.current = false;
      await refresh();
      notify("Đã lưu cài đặt món", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  function updateDishCatalog(
    id: string,
    changes: Partial<State["dishCatalog"][number]>,
  ) {
    catalogDirtyRef.current = true;
    setData((current) =>
      current
        ? {
            ...current,
            dishCatalog: current.dishCatalog.map((dish) =>
              dish.id === id ? { ...dish, ...changes } : dish,
            ),
          }
        : current,
    );
  }
  async function lockAudit() {
    await api("audit-logout").catch(() => undefined);
    setAuditStatus("locked");
    setAuditLogs([]);
    setAuditHasMore(false);
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify("Đã sao chép danh sách. Bạn có thể dán vào Zalo!", "success");
    } catch {
      notify(
        "Không đọc được clipboard. Hãy chọn và sao chép văn bản trong ô xem trước.",
        "warning",
      );
    }
  }
  async function setDishImageFile(index: number, file: Blob) {
    const dish = draft[index];
    if (!dish?.name.trim()) {
      notify("Nhập tên món trước khi dán ảnh.", "warning");
      return;
    }
    if (busy) return;
    setBusy(true);
    notify("Đang tối ưu ảnh…", "info");
    const url = URL.createObjectURL(file);
    try {
      const image = new window.Image();
      image.src = url;
      await image.decode();
      const scale = Math.min(
        1,
        1200 / Math.max(image.naturalWidth, image.naturalHeight),
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw Error("Không thể xử lý ảnh");
      let result = "";
      for (let attempt = 0; attempt < 6; attempt++) {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        result = canvas.toDataURL(
          "image/jpeg",
          Math.max(0.5, 0.85 - attempt * 0.07),
        );
        if (result.length < 1_900_000) break;
        canvas.width = Math.max(1, Math.round(canvas.width * 0.75));
        canvas.height = Math.max(1, Math.round(canvas.height * 0.75));
      }
      if (result.length >= 1_900_000)
        throw Error("Không thể nén ảnh này. Vui lòng thử ảnh khác.");
      await api("dish-image", { name: dish.name, image_url: result });
      setDraft((current) =>
        current.map((item) =>
          fold(item.name) === fold(dish.name)
            ? { ...item, image_url: result }
            : item,
        ),
      );
      await refresh();
      notify("Đã tự lưu ảnh vào menu và kho món.", "success");
    } catch (error) {
      notify(
        `Chưa lưu được ảnh: ${(error as Error).message}. Vui lòng dán lại để thử lại.`,
        "error",
      );
    } finally {
      setBusy(false);
      URL.revokeObjectURL(url);
    }
  }
  const stats = totals(data?.orders || []),
    mine = data?.orders.find((o) => o.member_id === member),
    noTodayMenu = date === today() && !data?.menu,
    menuLocked = !data?.menu || data.menu.status !== "open";
  const orderedMemberIds = new Set(data?.orders.map((order) => order.member_id) || []);
  const memberChoices = uniqueMemberChoices(
    data?.members.filter((candidate) => candidate.active) || [],
    orderedMemberIds,
    member,
  );
  const selectedMember = memberChoices.find((choice) => choice.member.id === member)?.member;
  const matchingMemberChoices = memberChoices.filter((choice) =>
    matchesMemberSearch(choice.member.name, memberSearch),
  );
  const duplicateMemberOrders = duplicateOrderedMemberNames(
    data?.members || [],
    orderedMemberIds,
  );
  const searchedMembers = (data?.members || []).filter((candidate) =>
    matchesMemberSearch(candidate.name, search),
  );
  const activeMembers = searchedMembers.filter((candidate) => candidate.active);
  const inactiveMembers = searchedMembers.filter((candidate) => !candidate.active);
  const pending: Portion[] = selected.length
    ? [...cart, { items: selected, quantity, note }]
    : cart;
  const orderPortions = (portions: Portion[]) =>
    portions.map((portion) => ({
      ...portion,
      names: portion.items.map(
        (id, index) =>
          data?.items.find((item) => item.id === id)?.name ||
          portion.names?.[index] ||
          "",
      ),
    }));
  const memberRow = (person: Member, archived = false) => (
    <div className="order-row member-admin-row" key={person.id}>
      <span className="avatar">{person.avatar || person.name[0]}</span>
      <b>{person.name}</b>
      <span>{person.trips} lần lấy cơm</span>
      <button
        disabled={busy}
        onClick={() =>
          void run(
            "member",
            { ...person, active: archived },
            archived
              ? `Đã khôi phục ${person.name}`
              : `Đã xóa ${person.name} khỏi danh sách đang hoạt động`,
          )
        }
      >
        {archived ? "Khôi phục" : "Xóa"}
      </button>
      <button
        disabled={busy}
        onClick={() => {
          const name = window.prompt("Tên thành viên", person.name);
          if (name === null || !name.trim()) return;
          const avatar =
            window.prompt(
              "Avatar chữ cái (tối đa 3 ký tự)",
              person.avatar || name[0],
            ) || "";
          void run("member", {
            ...person,
            name: name.trim(),
            avatar,
            active: person.active,
          });
        }}
      >
        Sửa
      </button>
    </div>
  );
  const estimated = pending.reduce(
    (s, p) =>
      s +
      p.quantity *
        portionPrice(
          data?.menu?.price || 0,
          p.items.flatMap((id) => {
            const item = data?.items.find((candidate) => candidate.id === id);
            return item ? [{ price: item.price, standalone: item.standalone }] : [];
          }),
        ),
    0,
  );
  const pendingItemIds = pending.flatMap((portion) => portion.items);
  const selectedHasStandalone = pendingItemIds.some(
    (id) => data?.items.find((item) => item.id === id)?.standalone,
  );
  function toggleSelectedItem(item: Item) {
    const id = item.id!;
    if (selected.includes(id)) {
      setSelected((current) => current.filter((currentId) => currentId !== id));
      return;
    }
    setSelected((current) => [...current, id]);
    if (item.standalone && !standaloneWarningShownRef.current) {
      standaloneWarningShownRef.current = true;
      notify(
        "Món mua lẻ được phép đặt cùng món khác. Món trong suất tính theo giá suất hoặc giá món thường cao nhất; mỗi món mua lẻ cộng giá riêng. Nếu chỉ mua lẻ thì không cộng giá suất.",
        "warning",
      );
    }
  }
  const groupedMeals = Object.values(
    (data?.orders || [])
      .flatMap((order) => order.portions.map((portion) => ({ order, portion })))
      .reduce(
        (groups, entry) => {
          const { order, portion } = entry;
          const key = portionKey(portion);
          const current = groups[key];
          groups[key] = current
            ? {
                ...current,
                quantity: current.quantity + portion.quantity,
                people: current.people.includes(order.name)
                  ? current.people
                  : [...current.people, order.name],
              }
            : {
                names: portion.names || [],
                quantity: portion.quantity,
                note: portion.note,
                people: [order.name],
              };
          return groups;
        },
        {} as Record<
          string,
          { names: string[]; quantity: number; note: string; people: string[] }
        >,
      ),
  );
  function editMenu() {
    setDraft(sortMenuItems(data?.items || []));
    setPrice(data?.menu?.price || data?.settings.price || 40000);
    setCutoff(data?.settings.cutoff || "10:30");
    setTab("Menu hôm nay");
  }
  function chooseMember(id: string) {
    const choice = memberChoices.find((option) => option.member.id === id);
    if (!choice) return;
    setMember(choice.member.id);
    setMemberSearch("");
    setMemberPickerOpen(false);
    setMemberPickerIndex(0);
    localStorage.setItem("member", choice.member.id);
    setCart([]);
    setSelected([]);
  }
  function exportCSV() {
    const rows = [
      ["Ngày", "Thành viên", "Suất", "Tiền", "Thanh toán"],
      ...(data?.reports || []).map((o) => [
        String(o.date).slice(0, 10),
        o.name,
        totals([o]).quantity,
        totals([o]).money,
        o.paid ? "Đã trả" : "Chưa trả",
      ]),
    ];
    const csv =
      "\uFEFF" +
      rows
        .map((r) =>
          r
            .map(
              (v) =>
                '"' +
                String(v)
                  .replace(/^[=+@-]/, "'$&")
                  .replaceAll('"', '""') +
                '"',
            )
            .join(","),
        )
        .join("\r\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "com-trua.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className={dark ? "app dark" : "app"}>
      <aside>
        <Link className="brand" href="/">
          <span className="brand-icon">
            <Utensils />
          </span>
          <span>
            CƠM TRƯA <b>365</b>
            <small>NGON MỖI NGÀY · VUI MỖI BỮA</small>
          </span>
        </Link>
        <div className="workspace">
          <span className="avatar">{data?.group.name[0] || "C"}</span>
          <div>
            <strong>{data?.group.name || "Không gian của bạn"}</strong>
            <small>Ăn cùng nhau, vui hơn!</small>
          </div>
        </div>
        <p className="nav-label">GÓC CƠM TRƯA</p>
        <nav>
          {tabs.map(([label, Icon]) => (
            <button
              key={label}
              aria-current={tab === label ? "page" : undefined}
              className={tab === label ? "active" : ""}
              onClick={() => startTransition(() => {
                if (label === "Menu hôm nay") editMenu();
                else setTab(label);
              })}
            >
              <Icon size={20} />
              <span>{label}</span>
              {label === "Đơn hôm nay" && <em>{data?.orders.length || 0}</em>}
            </button>
          ))}
        </nav>
        <div className="side-bottom">
          <div className="little-note">
            <Leaf size={25} />
            <strong>
              Bữa trưa nhỏ,
              <br />
              niềm vui lớn.
            </strong>
            <p>Đừng quên nghỉ ngơi và ăn trưa đúng giờ nhé!</p>
          </div>
          <button onClick={() => setDark(!dark)}>
            {dark ? <Sun size={18} /> : <Moon size={18} />} Giao diện{" "}
            {dark ? "sáng" : "tối"}
          </button>
          {data && (
            <button
              onClick={async () => {
                await api("logout");
                setData(null);
              }}
            >
              <LogOut size={18} /> Rời nhóm
            </button>
          )}
        </div>
      </aside>
      <main>
        <header>
          <span>
            Không gian làm việc <span className="muted"> / </span> <b>{tab}</b>
          </span>
          <div className="header-right">
            <span className="live-dot" />
            {error || !data ? "Chưa kết nối" : "Đồng bộ mỗi 4 giây"}
            {noTodayMenu && (
              <button
                className="menu-warning"
                onClick={editMenu}
                title="Nhập menu hôm nay"
              >
                ⚠ Chưa có menu hôm nay
              </button>
            )}
            <span className="avatar small">
              {data?.members.find((m) => m.id === member)?.name[0] || "B"}
            </span>
          </div>
        </header>
        <div className="content">
          {error && <div className="alert">{error}</div>}
          {!data ? (
            <section className="login card">
              <span className="eyebrow">CƠM TRƯA 365</span>
              <h1>Đang mở bếp…</h1>
              <p>Kết nối không gian dùng chung và tải thực đơn.</p>
            </section>
          ) : (
            <>
              <div className="heading">
                <div>
                  <span className="eyebrow">
                    BỮA TRƯA VUI VẺ, NGÀY LÀM VIỆC HỨNG KHỞI
                  </span>
                  <h1 key={tab}>
                    {tab === "Đặt cơm"
                      ? `Chào ${data.members.find((m) => m.id === member)?.name || "bạn"}, hôm nay ăn gì?`
                      : tab === "Lịch lấy cơm"
                        ? "Lịch người đi mua cơm"
                        : tab}
                  </h1>
                  <p>
                    {new Intl.DateTimeFormat("vi-VN", {
                      dateStyle: "full",
                      timeZone: "Asia/Ho_Chi_Minh",
                    }).format(new Date(date + "T12:00:00+07:00"))}{" "}
                    <span className="dot-sep">•</span> Đặt cơm nhanh – Ăn trưa
                    vui vẻ!
                  </p>
                </div>
                <DatePicker
                  value={date}
                  onChange={(day) => {
                    setScheduleWeekStart(startOfVietnamWeek(day));
                    setScheduleMonth(monthStart(day));
                    if (day === date) return;
                    setDate(day);
                    setData((previous) =>
                      previous
                        ? { ...previous, menu: null, items: [], orders: [] }
                        : previous,
                    );
                    setCart([]);
                    setSelected([]);
                  }}
                />
              </div>
              <div className="stats">
                {[
                  [Users, "Người đã đặt", data.orders.length, "thành viên"],
                  [Utensils, "Tổng suất cơm", stats.quantity, "suất ngon"],
                  [
                    ClipboardList,
                    "Tổng tiền dự kiến",
                    money(stats.money),
                    "cho bữa trưa hôm nay",
                  ],
                  [
                    Leaf,
                    "Chưa đăng ký",
                    data.members.filter(
                      (m) =>
                        m.active &&
                        !data.orders.some((o) => o.member_id === m.id),
                    ).length,
                    "người chưa chọn món",
                  ],
                ].map(([Icon, label, value, caption], i) => {
                  const I = Icon as typeof Users;
                  return (
                    <div className="stat card" key={i}>
                      <span className={"stat-icon color" + i}>
                        <I size={21} />
                      </span>
                      <span className="muted">{String(label)}</span>
                      <strong>{String(value)}</strong>
                      <small>{String(caption)}</small>
                    </div>
                  );
                })}
              </div>
              {tab === "Đặt cơm" && (
                <div className="tab-panel">
                  <OrderBanner
                    key={`${data.menu?.cutoff}-${data.menu?.status}`}
                    menu={data.menu}
                    defaultCutoff={data.settings.cutoff}
                    busy={busy}
                    onReopen={() =>
                      void run("status", { status: "open" }, "Đã mở lại đăng ký thêm 1 giờ")
                    }
                  />
                  <div className="order-layout">
                    <section>
                      <div className="section-heading">
                        <h2>
                          Thực đơn hôm nay{" "}
                          <span className="count">{data.items.length} món</span>
                        </h2>
                        <button onClick={editMenu}>
                          <Plus size={17} />{" "}
                          {data.menu ? "Sửa thực đơn" : "Nhập từ Zalo"}
                        </button>
                      </div>
                      <div className="search">
                        <Search size={18} />
                        <input
                          placeholder="Tìm món bạn thích…"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                        />
                      </div>
                      <div className="chips">
                        {["Tất cả", ...categories].map((c) => (
                          <button
                            className={filter === c ? "chosen" : ""}
                            aria-pressed={filter === c}
                            onClick={() => setFilter(c)}
                            key={c}
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                      {!data.menu ? (
                        <div className="empty card">
                          <span>🍱</span>
                          <h2>Bếp hôm nay đang chờ thực đơn</h2>
                          <p>
                            Dán tin nhắn từ Zalo để cả nhóm bắt đầu chọn món.
                          </p>
                          <button className="primary" onClick={editMenu}>
                            <Plus size={18} /> Nhập thực đơn từ Zalo
                          </button>
                        </div>
                      ) : (
                        <div className="food-grid">
                          {sortMenuItems(data.items)
                            .filter(
                              (i) =>
                                fold(i.name).includes(fold(search)) &&
                                (filter === "Tất cả" || i.category === filter),
                            )
                            .map((item, i) => (
                              <button
                                key={item.id}
                                disabled={menuLocked || item.sold_out}
                                className="food card"
                                aria-pressed={selected.includes(item.id!)}
                                onClick={() => toggleSelectedItem(item)}
                              >
                                <div className="food-art">
                                  {item.image_url ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={item.image_url} alt="" />
                                  ) : (
                                    <span>
                                      {item.category === "Món rau" ? (
                                        "🥬"
                                      ) : item.category === "Món canh" ? (
                                        "🥣"
                                      ) : item.category === "Tráng miệng" ? (
                                        "🍮"
                                      ) : item.standalone ? (
                                        <ShoppingBag size={24} />
                                      ) : (
                                        "🍱"
                                      )}
                                    </span>
                                  )}
                                  <b>{String(i + 1).padStart(2, "0")}</b>
                                  <span className="checkbox" aria-hidden="true" />
                                </div>
                                <div className="food-info">
                                  <small>{item.category}</small>
                                  <h3>{item.name}</h3>
                                  <div>
                                    <strong>
                                      {money(item.price || data.menu!.price)}
                                    </strong>
                                    <small>
                                      {item.sold_out
                                        ? "Hết món"
                                        : `${data.orders.filter((o) => o.portions.some((p) => p.items.includes(item.id!))).length} người chọn`}
                                    </small>
                                  </div>
                                </div>
                              </button>
                            ))}
                        </div>
                      )}
                    </section>
                    <section className="basket card">
                      <h2>
                        <Utensils size={21} /> Suất cơm của bạn
                      </h2>
                      <div className="member-picker">
                        <label htmlFor="member-search">Người ăn</label>
                        <div className="member-picker-input-wrap">
                          <Search size={17} aria-hidden="true" />
                          <input
                            id="member-search"
                            role="combobox"
                            aria-autocomplete="list"
                            aria-expanded={memberPickerOpen}
                            aria-controls="member-search-options"
                            aria-activedescendant={
                              memberPickerOpen && matchingMemberChoices[memberPickerIndex]
                                ? `member-option-${matchingMemberChoices[memberPickerIndex].member.id}`
                                : undefined
                            }
                            autoComplete="off"
                            placeholder="Tìm người ăn..."
                            value={memberSearch || selectedMember?.name || ""}
                            onFocus={() => {
                              setMemberSearch("");
                              setMemberPickerOpen(true);
                              setMemberPickerIndex(0);
                            }}
                            onBlur={() =>
                              window.setTimeout(() => setMemberPickerOpen(false), 120)
                            }
                            onChange={(e) => {
                              setMemberSearch(e.target.value);
                              setMember("");
                              localStorage.removeItem("member");
                              setMemberPickerOpen(true);
                              setMemberPickerIndex(0);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "ArrowDown") {
                                e.preventDefault();
                                setMemberPickerOpen(true);
                                setMemberPickerIndex((index) =>
                                  Math.min(index + 1, matchingMemberChoices.length - 1),
                                );
                              } else if (e.key === "ArrowUp") {
                                e.preventDefault();
                                setMemberPickerIndex((index) => Math.max(0, index - 1));
                              } else if (e.key === "Enter") {
                                const option = matchingMemberChoices[memberPickerIndex];
                                if (memberPickerOpen && option) {
                                  e.preventDefault();
                                  chooseMember(option.member.id);
                                }
                              } else if (e.key === "Escape") {
                                setMemberPickerOpen(false);
                                setMemberSearch("");
                              }
                            }}
                          />
                        </div>
                        {memberPickerOpen && (
                          <div
                            className="member-picker-options"
                            id="member-search-options"
                            role="listbox"
                            aria-label="Thành viên"
                          >
                            {matchingMemberChoices.length ? (
                              matchingMemberChoices.map((choice, index) => (
                                <button
                                  className={
                                    index === memberPickerIndex ? "highlighted" : ""
                                  }
                                  id={`member-option-${choice.member.id}`}
                                  key={choice.member.id}
                                  type="button"
                                  role="option"
                                  aria-selected={choice.member.id === member}
                                  onMouseEnter={() => setMemberPickerIndex(index)}
                                  onClick={() => chooseMember(choice.member.id)}
                                >
                                  <span className="member-picker-avatar">
                                    {choice.member.avatar || choice.member.name[0]}
                                  </span>
                                  <span className="member-picker-name">
                                    {choice.member.name}
                                  </span>
                                  {orderedMemberIds.has(choice.member.id) ? (
                                    <small>Đã đặt hôm nay</small>
                                  ) : null}
                                </button>
                              ))
                            ) : (
                              <div className="member-picker-empty" role="status">
                                Không tìm thấy thành viên phù hợp.
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      {duplicateMemberOrders.length > 0 && (
                        <div className="inline-warning member-duplicate-warning" role="alert">
                          Có nhiều hồ sơ cùng tên đã có đơn hôm nay ({duplicateMemberOrders
                            .join(", ")}). Các đơn được giữ riêng; cần kiểm tra hồ sơ trong quản trị thành viên.
                        </div>
                      )}
                      {mine && (
                        <div className="existing">
                          <b>Bạn đã có đơn hôm nay</b>
                          <p>
                            {mine.portions
                              .map(
                                (p) => p.names?.join(" + ") + " ×" + p.quantity,
                              )
                              .join("; ")}
                          </p>
                          {mine.editable && !menuLocked && (
                            <div className="actions">
                              <button
                                onClick={() => {
                                  setCart(mine.portions);
                                  setSelected([]);
                                }}
                              >
                                Sửa đơn
                              </button>
                              <button
                                onClick={() => {
                                  if (confirm("Hủy đơn cơm này?"))
                                    void run("cancel", { member });
                                }}
                              >
                                Hủy đơn
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                      {pending.length ? (
                        pending.map((p, i) => (
                          <div className="portion" key={i}>
                            <b>{p.quantity} × </b>
                            {p.items
                              .map(
                                (id) =>
                                  data.items.find((it) => it.id === id)?.name,
                              )
                              .join(" + ")}
                            {i < cart.length && (
                              <button
                                onClick={() =>
                                  setCart(cart.filter((_, n) => n !== i))
                                }
                              >
                                ×
                              </button>
                            )}
                          </div>
                        ))
                      ) : (
                        <p className="muted basket-empty">
                          Chạm vào món ăn để thêm
                          <br />
                          vào bữa trưa của bạn.
                        </p>
                      )}
                      <label>
                        Số suất giống nhau
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={quantity}
                          onChange={(e) => setQuantity(Number(e.target.value))}
                        />
                      </label>
                      <label>
                        Ghi chú
                        <input
                          value={note}
                          placeholder="Bạn muốn dặn bếp điều gì?"
                          onChange={(e) => setNote(e.target.value)}
                        />
                      </label>
                      <div className="chips">
                        {["Ít cơm", "Không hành", "Không cay"].map((n) => (
                          <button
                            key={n}
                            className={note === n ? "chosen" : ""}
                            aria-pressed={note === n}
                            onClick={() => setNote(n)}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                      <button
                        disabled={!selected.length}
                        onClick={() => {
                          setCart(pending);
                          setSelected([]);
                          setNote("");
                          setQuantity(1);
                        }}
                      >
                        <Plus size={16} /> Thêm tổ hợp suất khác
                      </button>
                      {selectedHasStandalone && (
                        <div className="inline-warning" role="status">
                          Món mua lẻ được tính giá riêng. Món trong suất tính theo
                          giá suất hoặc món thường cao nhất; nếu chỉ mua lẻ thì
                          không cộng giá suất cơm.
                        </div>
                      )}
                      <div className="total">
                        <span>Tổng dự kiến</span>
                        <strong key={estimated}>{money(estimated)}</strong>
                      </div>
                      <button
                        className="primary wide"
                        disabled={
                          busy ||
                          menuLocked ||
                          !selectedMember ||
                          !pending.length
                        }
                        onClick={async () => {
                          if (!selectedMember) return;
                          if (
                            await run(
                              "order",
                              {
                                member: selectedMember.id,
                                portions: orderPortions(pending),
                              },
                              "Đã lưu đơn cơm!",
                            )
                          ) {
                            setCart([]);
                            setSelected([]);
                          }
                        }}
                      >
                        Xác nhận đặt cơm <ArrowRight size={18} />
                      </button>
                      <small className="muted">
                        Tối đa {data.settings.maxItems} món / suất. Giá suất là
                        giá cao nhất giữa giá mặc định và các món đã chọn.
                      </small>
                      <section className="today-orders card">
                        <div className="section-heading">
                          <h2>Đồng nghiệp đã đặt ({data.orders.length})</h2>
                          <span className="muted">Bấm để chọn giống</span>
                        </div>
                        {data.orders.length === 0 ? (
                          <p className="muted">Chưa có ai đặt cơm hôm nay.</p>
                        ) : (
                          data.orders.map((order) => (
                            <div className="today-order" key={order.id}>
                              <span className="avatar">{order.name[0]}</span>
                              <div>
                                <b>{order.name}</b>
                                <small>
                                  {order.portions
                                    .map(
                                      (portion) =>
                                        `${portion.names?.join(" + ")} ×${portion.quantity}`,
                                    )
                                    .join("; ")}
                                </small>
                              </div>
                              <button
                                title="Chọn tổ hợp món này"
                                disabled={
                                  busy ||
                                  menuLocked ||
                                  !selectedMember
                                }
                                onClick={async () => {
                                  if (!selectedMember) return;
                                  if (
                                    await run(
                                      "order",
                                      {
                                        member: selectedMember.id,
                                        portions: orderPortions(order.portions),
                                      },
                                      `Đã thêm món của ${order.name} vào đơn!`,
                                    )
                                  ) {
                                    setCart([]);
                                    setSelected([]);
                                  }
                                }}
                              >
                                {selectedMember
                                  ? "Copy món vào đơn"
                                  : "Chọn người trước"}
                              </button>
                            </div>
                          ))
                        )}
                      </section>
                    </section>
                  </div>
                </div>
              )}
              {tab === "Menu hôm nay" && (
                <section className="tab-panel card editor">
                  <h2>Menu thực đơn hôm nay</h2>
                  <p>
                    Dán tin nhắn, kiểm tra lại ngày và chỉnh sửa món trước khi
                    lưu.
                  </p>
                  <textarea
                    rows={7}
                    value={raw}
                    onChange={(e) => setRaw(e.target.value)}
                    placeholder="Dán toàn bộ tin nhắn thực đơn tại đây…"
                  />
                  <div className="actions">
                    <button
                      onClick={async () => {
                        try {
                          setRaw(await navigator.clipboard.readText());
                        } catch {
                          notify("Vui lòng dán thủ công vào ô văn bản.", "warning");
                        }
                      }}
                    >
                      Dán từ bộ nhớ tạm
                    </button>
                    <button onClick={() => setRaw("")}>Xóa nội dung</button>
                    <button
                      className="primary"
                      onClick={() => {
                        try {
                          const p = parseMenu(raw, date);
                          setDraft(sortMenuItems(p.items));
                          setDate(p.date);
                          notify(
                            p.warnings.join("\n") ||
                              `Đã tìm thấy ${p.items.length} món`,
                            p.warnings.length ? "warning" : "success",
                          );
                        } catch (e) {
                          notify((e as Error).message, "error");
                        }
                      }}
                    >
                      Phân tích thực đơn
                    </button>
                  </div>
                  {data.menu && (
                    <div className="alert">
                      Đã có thực đơn ngày này. Mọi người đều có thể chỉnh sửa;
                      đơn cũ vẫn giữ nguyên tên và giá tại thời điểm đặt.
                    </div>
                  )}
                  <div className="actions">
                    <label>
                      Giá mặc định
                      <input
                        type="number"
                        value={price}
                        onChange={(e) => setPrice(+e.target.value)}
                      />
                    </label>
                    <label>
                      Giờ chốt
                      <input
                        type="time"
                        value={cutoff}
                        onChange={(e) => setCutoff(e.target.value)}
                      />
                    </label>
                  </div>
                  {draft.map((it, i) => (
                    <div className="draft-row" key={i}>
                      <span className="draft-index">{i + 1}</span>
                      <div className="draft-thumb">
                        {it.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={it.image_url} alt="" />
                        ) : (
                          "🍱"
                        )}
                      </div>
                      <input
                        className="draft-name"
                        aria-label="Tên món"
                        value={it.name}
                        onChange={(e) =>
                          setDraft(
                            draft.map((x, j) =>
                              i === j ? { ...x, name: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      <select
                        className="draft-category dish-category"
                        aria-label={`Loại món: ${it.name || `món ${i + 1}`}`}
                        value={it.category}
                        onChange={(e) =>
                          setDraft(
                            draft.map((x, j) =>
                              i === j ? { ...x, category: e.target.value } : x,
                            ),
                          )
                        }
                      >
                        {categories.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                      <label className="image-field">
                        Ảnh
                        <textarea
                          aria-label={`Dán ảnh cho ${it.name}`}
                          placeholder="Bấm vào đây rồi Ctrl+V ảnh"
                          value=""
                          onChange={() => {}}
                          onPaste={(e) => {
                            e.preventDefault();
                            const image =
                              Array.from(e.clipboardData.items)
                                .find(
                                  (item) =>
                                    item.kind === "file" &&
                                    item.type.startsWith("image/"),
                                )
                                ?.getAsFile() ||
                              Array.from(e.clipboardData.files).find((file) =>
                                file.type.startsWith("image/"),
                              );
                            if (image) {
                              setDishImageFile(i, image);
                            } else {
                              notify(
                                "Clipboard không có ảnh. Hãy chọn Sao chép hình ảnh hoặc chụp màn hình, rồi Ctrl+V tại ô này.",
                                "warning",
                              );
                            }
                          }}
                        />
                        {it.image_url && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              if (
                                await run(
                                  "delete-dish-image",
                                  { name: it.name },
                                  "Đã xóa ảnh khỏi menu và kho món",
                                )
                              ) {
                                setDraft((current) =>
                                  current.map((item) =>
                                    fold(item.name) === fold(it.name)
                                      ? { ...item, image_url: null }
                                      : item,
                                  ),
                                );
                              }
                            }}
                          >
                            Xóa ảnh
                          </button>
                        )}
                      </label>
                      <label className="price-field">
                        Giá
                        <input
                          type="number"
                          min={0}
                          value={it.price ?? ""}
                          placeholder="Mặc định"
                          onChange={(e) =>
                            setDraft(
                              draft.map((x, j) =>
                                i === j
                                  ? {
                                      ...x,
                                      price: e.target.value
                                        ? Number(e.target.value)
                                        : null,
                                    }
                                  : x,
                              ),
                            )
                          }
                        />
                      </label>
                      <label className="draft-standalone">
                        <input
                          type="checkbox"
                          checked={it.standalone}
                          onChange={(e) =>
                            setDraft(
                              draft.map((x, j) =>
                                i === j
                                  ? { ...x, standalone: e.target.checked }
                                  : x,
                              ),
                            )
                          }
                        />
                        Mua lẻ
                      </label>
                      <label className="draft-sold-out">
                        <input
                          type="checkbox"
                          checked={it.sold_out}
                          onChange={(e) =>
                            setDraft(
                              draft.map((x, j) =>
                                i === j
                                  ? { ...x, sold_out: e.target.checked }
                                  : x,
                              ),
                            )
                          }
                        />{" "}
                        Hết
                      </label>
                      <button
                        className="draft-move"
                        disabled={i === 0}
                        onClick={() => {
                          const next = [...draft];
                          [next[i - 1], next[i]] = [next[i], next[i - 1]];
                          setDraft(next);
                        }}
                      >
                        ↑
                      </button>
                      <button
                        className="draft-remove"
                        onClick={() =>
                          setDraft(draft.filter((_, j) => i !== j))
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <div className="actions">
                    <button
                      onClick={() =>
                        setDraft([
                          ...draft,
                          {
                            name: "",
                            category: "Món chính",
                            price: null,
                            sold_out: false,
                            standalone: false,
                            image_url: null,
                          },
                        ])
                      }
                    >
                      <Plus size={16} />
                      Thêm món
                    </button>
                    <button
                      disabled={busy || !draft.length}
                      className="primary"
                      onClick={async () => {
                        if (
                          confirm("Lưu thực đơn cho ngày " + date + "?") &&
                          (await run("menu", { items: draft, price, cutoff }))
                        )
                          setTab("Đặt cơm");
                      }}
                    >
                      Xác nhận lưu thực đơn
                    </button>
                  </div>
                </section>
              )}
              {tab === "Đơn hôm nay" && (
                <section className="tab-panel card editor">
                  <div className="section-heading">
                    <h2>Danh sách đăng ký</h2>
                    {data.admin && (
                      <select
                        aria-label="Trạng thái thực đơn"
                        value={data.menu?.status || "open"}
                        onChange={(e) =>
                          void run("status", { status: e.target.value })
                        }
                      >
                        {[
                          ["open", "Mở đăng ký"],
                          ["closed", "Đã chốt"],
                          ["sent", "Đã gửi người bán"],
                          ["picking", "Đang lấy cơm"],
                          ["received", "Đã nhận"],
                          ["completed", "Hoàn thành"],
                        ].map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="meal-summary card">
                    <h3>Tổng hợp theo suất giống nhau</h3>
                    {groupedMeals.length ? (
                      groupedMeals.map((meal, index) => (
                        <div className="meal-summary-row" key={index}>
                          <span>
                            {meal.people.join("+")}: {meal.names.join(" + ")}
                          </span>
                          <b>×{meal.quantity}</b>
                          {meal.note && <small>{meal.note}</small>}
                        </div>
                      ))
                    ) : (
                      <p className="muted">Chưa có suất nào.</p>
                    )}
                  </div>
                  {data.orders.map((o) => (
                    <div className="order-row" key={o.id}>
                      <span className="avatar">{o.name[0]}</span>
                      <div>
                        <b>
                          {o.name}{" "}
                          {o.late && (
                            <span className="late-badge">Đặt muộn</span>
                          )}
                        </b>
                        <p>
                          {o.portions
                            .map(
                              (p) =>
                                `${p.names?.join(" + ")} ×${p.quantity}${p.note ? " · " + p.note : ""}`,
                            )
                            .join("; ")}
                        </p>
                      </div>
                      <strong>{money(totals([o]).money)}</strong>
                      <button
                        disabled={!data.admin || busy}
                        onClick={() =>
                          void run("paid", { id: o.id, paid: !o.paid })
                        }
                      >
                        {o.paid ? "✓ Đã trả" : "Chưa trả"}
                      </button>
                      <button
                        className="danger-button"
                        disabled={!data.admin || busy}
                        onClick={() => {
                          if (confirm(`Xóa suất cơm của ${o.name}?`))
                            void run(
                              "delete-order",
                              { id: o.id },
                              "Đã xóa suất cơm",
                            );
                        }}
                      >
                        Xóa
                      </button>
                    </div>
                  ))}
                  {!data.orders.length && (
                    <p className="empty">Chưa có đơn đăng ký cho ngày này.</p>
                  )}
                  <h3>Nội dung gửi Zalo</h3>
                  <textarea
                    readOnly
                    rows={9}
                    value={message(date, data.orders)}
                  />
                  <div className="actions">
                    <button
                      className="primary"
                      onClick={() => void copy(message(date, data.orders))}
                    >
                      <Copy size={16} /> Copy toàn bộ
                    </button>
                    <button
                      onClick={() =>
                        void copy(message(date, mine ? [mine] : []))
                      }
                    >
                      Copy đơn của tôi
                    </button>
                    <button
                      onClick={() =>
                        void copy(location.origin + "/?date=" + date)
                      }
                    >
                      Copy link
                    </button>
                  </div>
                </section>
              )}
              {tab === "Lịch lấy cơm" && (
                <section className="tab-panel card pickup-schedule">
                  <div className="schedule-heading">
                    <div>
                      <span className="eyebrow">PHÂN CÔNG THỦ CÔNG</span>
                      <h2>Lịch lấy cơm trong tuần</h2>
                    </div>
                    <div className="schedule-week-nav">
                      <button aria-label="Tuần trước" onClick={() => setScheduleWeekStart((week) => shiftIsoDate(week, -7))}>
                        <ChevronLeft size={17} />
                      </button>
                      <button onClick={() => setScheduleWeekStart(startOfVietnamWeek(today()))}>Tuần này</button>
                      <button aria-label="Tuần sau" onClick={() => setScheduleWeekStart((week) => shiftIsoDate(week, 7))}>
                        <ChevronRight size={17} />
                      </button>
                    </div>
                  </div>
                  <p className="schedule-help">
                    Công tắc xanh ghi nhận người dùng tiền cá nhân ứng trước cho cả nhóm. Mọi người đều có thể chỉnh lịch.
                  </p>
                  <div className="schedule-grid">
                    {weekDates(scheduleWeekStart).map((day, index) => {
                      const dayAssignments = assignments.filter((assignment) => assignment.pickup_date.slice(0, 10) === day);
                      const assignedIds = new Set(dayAssignments.map((assignment) => assignment.member_id));
                      const weekdayNames = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ Nhật"];
                      const displayDate = new Intl.DateTimeFormat("vi-VN", {
                        day: "numeric",
                        month: "numeric",
                        timeZone: "Asia/Ho_Chi_Minh",
                      }).format(new Date(`${day}T12:00:00+07:00`));
                      return (
                        <article className={`schedule-day${day === vietnamDate() ? " is-today" : ""}`} key={day}>
                          <header>
                            <strong>{weekdayNames[index]}</strong>
                            <span>{displayDate}</span>
                            {day === vietnamDate() && <em>Hôm nay</em>}
                          </header>
                          <div className="schedule-assignments">
                            {dayAssignments.length ? dayAssignments.map((assignment) => (
                              <div className="schedule-assignment" key={assignment.id}>
                                <span className="avatar">{assignment.avatar || assignment.name[0]}</span>
                                <b title={assignment.name}>{assignment.name}</b>
                                <label
                                  className={`schedule-paid${assignment.paid ? " is-paid" : ""}`}
                                  title="Tích nếu người này ứng tiền mua cơm cho cả nhóm"
                                >
                                  <input
                                    type="checkbox"
                                    aria-label={`Người ứng tiền mua cơm: ${assignment.name}`}
                                    checked={assignment.paid}
                                    disabled={busy}
                                    onChange={(event) => void updateSchedule("pickup-paid", {
                                      id: assignment.id,
                                      version: assignment.version,
                                      pickupDate: day,
                                      memberId: assignment.member_id,
                                      paid: event.target.checked,
                                    }, event.target.checked ? `${assignment.name} được ghi nhận là người ứng tiền` : `Đã bỏ đánh dấu người ứng tiền cho ${assignment.name}`)}
                                  />
                                  <span className="schedule-switch" aria-hidden="true">
                                    <span />
                                  </span>
                                  <CircleDollarSign size={17} aria-hidden="true" />
                                </label>
                                <button
                                  className="schedule-remove"
                                  aria-label={`Bỏ phân công ${assignment.name}`}
                                  disabled={busy}
                                  onClick={() => void updateSchedule("pickup-remove", {
                                    id: assignment.id,
                                    version: assignment.version,
                                    pickupDate: day,
                                    memberId: assignment.member_id,
                                  }, `Đã bỏ phân công ${assignment.name}`)}
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            )) : (
                              <p className="schedule-empty">Chưa phân công người mua cơm.</p>
                            )}
                          </div>
                          <PickupPicker
                            label={`Thêm người đi mua ${weekdayNames[index]}`}
                            members={data.members.filter((person) => person.active && !assignedIds.has(person.id))}
                            disabled={busy || schedule?.week !== scheduleWeekStart}
                            onPick={(memberId) => void updateSchedule("pickup-add", {
                              pickupDate: day, memberId,
                            }, "Đã thêm người vào lịch lấy cơm")}
                          />
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}
              {tab === "Lịch lấy cơm" && (
                <MealCalendar
                  month={scheduleMonth}
                  onMonthChange={setScheduleMonth}
                  meals={schedule?.month === scheduleMonth ? schedule.meals : undefined}
                />
              )}
              {tab === "Lịch sử" && (
                <section className="tab-panel card editor">
                  <h2>Lịch sử người lấy cơm</h2>
                  {data.history.length ? (
                    data.history.map((h) => (
                      <div className="order-row history-row" key={h.id}>
                        <span>{String(h.date).slice(0, 10)}</span>
                        <strong>{h.name}</strong>
                        <span className="pill">
                          {h.source === "assignment" ? "Đã phân công" : "Đã xác nhận"}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="empty">
                      Chưa có chuyến lấy cơm được xác nhận.
                    </p>
                  )}
                  <h3>Số lần lấy cơm</h3>
                  {data.members.map((m) => (
                    <div className="bar-row" key={m.id}>
                      <span>{m.name}</span>
                      <div
                        style={{
                          width: `${Math.max(2, (m.trips / Math.max(1, ...data.members.map((x) => x.trips))) * 65)}%`,
                        }}
                      />
                      <b>{m.trips}</b>
                    </div>
                  ))}
                </section>
              )}
              {tab === "Nhật ký" && (
                <section className="tab-panel card editor audit-panel">
                  <div className="section-heading">
                    <h2><Activity size={21} /> Nhật ký hoạt động</h2>
                    {auditStatus === "unlocked" && (
                      <button onClick={() => void lockAudit()}>Khóa nhật ký</button>
                    )}
                  </div>
                  {auditStatus !== "unlocked" ? (
                    <div className="audit-locked">
                      <LockKeyhole size={26} />
                      <h3>Nhật ký chi tiết dành cho quản trị viên</h3>
                      <p>
                        Thiết bị hiển thị theo loại máy/trình duyệt và hệ điều hành; hostname thật không được trình duyệt cung cấp. IP chỉ lưu khi request đi qua Cloudflare hoặc proxy tin cậy.
                      </p>
                      {auditStatus === "unconfigured" ? (
                        <div className="inline-warning" role="status">
                          Chưa cấu hình mật khẩu audit trên server qua biến môi trường <code>COMTRUA_AUDIT_PASSWORD</code> (tối thiểu 16 ký tự).
                        </div>
                      ) : (
                        <form
                          className="audit-login-form"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void unlockAudit();
                          }}
                        >
                          <label htmlFor="audit-password">Mật khẩu quản trị</label>
                          <input
                            id="audit-password"
                            type="password"
                            autoComplete="current-password"
                            value={auditPassword}
                            onChange={(event) => setAuditPassword(event.target.value)}
                            placeholder="Nhập mật khẩu quản trị"
                          />
                          <button className="primary" disabled={auditLoading || !auditPassword}>
                            {auditLoading ? "Đang kiểm tra…" : "Mở nhật ký"}
                          </button>
                        </form>
                      )}
                      {auditError && auditStatus !== "unconfigured" && (
                        <p className="audit-error" role="alert">{auditError}</p>
                      )}
                    </div>
                  ) : (
                    <>
                      <p className="audit-note">
                        Người thao tác được ghi là phiên nhóm chưa xác định vì ứng dụng không có đăng nhập cá nhân. Không lưu mật khẩu, cookie, ghi chú đơn, ảnh hoặc User-Agent thô.
                      </p>
                      <div className="audit-list">
                        {auditLogs.map((entry) => (
                          <article className="audit-entry" key={entry.id}>
                            <header>
                              <strong>{entry.action}</strong>
                              <span className={`pill${entry.outcome === "rejected" ? " danger" : ""}`}>
                                {entry.outcome === "success" ? "Thành công" : "Bị từ chối"}
                              </span>
                              <time>{new Intl.DateTimeFormat("vi-VN", {
                                dateStyle: "short",
                                timeStyle: "medium",
                                timeZone: "Asia/Ho_Chi_Minh",
                              }).format(new Date(entry.created_at))}</time>
                            </header>
                            <p>{entry.actor_label} · {entry.device_label}</p>
                            <p>IP: {entry.ip_address || "Không có IP từ proxy tin cậy"}{entry.subject_id ? ` · Đối tượng: ${entry.subject_id}` : ""}</p>
                            <pre>{JSON.stringify(entry.changes, null, 2)}</pre>
                          </article>
                        ))}
                        {!auditLogs.length && !auditLoading && (
                          <p className="empty">Chưa có thao tác nào được ghi lại.</p>
                        )}
                      </div>
                      {auditHasMore && (
                        <button disabled={auditLoading} onClick={() => void loadAudit(auditLogs.length, true)}>
                          {auditLoading ? "Đang tải…" : "Tải thêm nhật ký"}
                        </button>
                      )}
                    </>
                  )}
                </section>
              )}
              {tab === "Thêm" && (
                <div className="tab-panel more-grid">
                  <section className="card editor">
                    <h2>
                      <Users /> Thành viên
                    </h2>
                    <input
                      placeholder="Tìm tên không dấu…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    <div className="active-member-list">
                      {activeMembers.length ? (
                        activeMembers.map((person) => memberRow(person))
                      ) : (
                        <p className="member-admin-empty">
                          Không có thành viên đang hoạt động phù hợp.
                        </p>
                      )}
                    </div>
                    {inactiveMembers.length > 0 && (
                      <details className="archived-members">
                        <summary>
                          Đã xóa khỏi danh sách ({inactiveMembers.length}) ·
                          xem hoặc khôi phục
                        </summary>
                        <div className="archived-member-list">
                          {inactiveMembers.map((person) =>
                            memberRow(person, true),
                          )}
                        </div>
                      </details>
                    )}
                    <textarea
                      placeholder="Thêm thành viên, mỗi tên một dòng"
                      value={names}
                      onChange={(e) => setNames(e.target.value)}
                    />
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={async () => {
                        if (
                          await run("members", {
                            names: names
                              .split("\n")
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        )
                          setNames("");
                      }}
                    >
                      Thêm danh sách
                    </button>
                  </section>
                  <section className="card editor" data-settings>
                    <h2>
                      <Settings /> Cài đặt chung
                    </h2>
                    <p>Mọi người trong nhóm đều có thể thêm và sửa thực đơn.</p>
                    <label>
                      Giá mặc định
                      <input
                        type="number"
                        value={data.settings.price}
                        onChange={(e) =>
                          setData({
                            ...data,
                            settings: {
                              ...data.settings,
                              price: +e.target.value,
                            },
                          })
                        }
                      />
                    </label>
                    <label>
                      Giờ chốt
                      <input
                        type="time"
                        value={data.settings.cutoff}
                        onChange={(e) =>
                          setData({
                            ...data,
                            settings: {
                              ...data.settings,
                              cutoff: e.target.value,
                            },
                          })
                        }
                      />
                    </label>
                    <label>
                      Số món tối đa / suất
                      <input
                        type="number"
                        value={data.settings.maxItems}
                        onChange={(e) =>
                          setData({
                            ...data,
                            settings: {
                              ...data.settings,
                              maxItems: +e.target.value,
                            },
                          })
                        }
                      />
                    </label>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        void run("settings", { value: data.settings })
                      }
                    >
                      Lưu cài đặt
                    </button>
                    <button onClick={editMenu}>Quản lý thực đơn</button>
                    <hr />
                    <h3>Kho món đã từng nhập</h3>
                    <p className="muted">
                      Món mới sẽ được đánh dấu để bạn cài giá và loại bán.
                    </p>
                    {data.dishCatalog.some((dish) => dish.price == null) && (
                      <div className="inline-warning">
                        Có món mới chưa cài giá. Hãy hoàn thiện trước khi áp
                        dụng cho lần nhập menu tiếp theo.
                      </div>
                    )}
                    {data.dishCatalog.length ? (
                      <div className="catalog-list">
                        {data.dishCatalog.map((dish) => (
                          <div className="catalog-row" key={dish.id}>
                            <strong>{dish.name}</strong>
                            <select
                              className="dish-category"
                              aria-label={`Loại món: ${dish.name}`}
                              value={dish.category}
                              onChange={(e) =>
                                updateDishCatalog(dish.id, { category: e.target.value })
                              }
                            >
                              {categories.map((category) => (
                                <option key={category} value={category}>{category}</option>
                              ))}
                            </select>
                            <input
                              type="url"
                              placeholder="URL ảnh"
                              value={dish.image_url || ""}
                              onChange={(e) =>
                                updateDishCatalog(dish.id, { image_url: e.target.value || null })
                              }
                            />
                            <input
                              type="number"
                              min={0}
                              placeholder="Giá"
                              value={dish.price ?? ""}
                              onChange={(e) =>
                                updateDishCatalog(dish.id, {
                                  price: e.target.value ? Number(e.target.value) : null,
                                })
                              }
                            />
                            <label>
                              <input
                                type="checkbox"
                                checked={dish.standalone}
                                onChange={(e) =>
                                  updateDishCatalog(dish.id, { standalone: e.target.checked })
                                }
                              />
                              Mua lẻ
                            </label>
                            {dish.price == null && (
                              <small className="catalog-warning">
                                Chưa cài giá
                              </small>
                            )}
                          </div>
                        ))}
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() => void saveDishCatalog()}
                        >
                          Lưu cài đặt món
                        </button>
                      </div>
                    ) : (
                      <p className="muted">Chưa có món nào được lưu.</p>
                    )}
                  </section>
                  <section className="card editor">
                    <h2>
                      <BarChart3 /> Thống kê & thanh toán
                    </h2>
                    <p>
                      Tổng {totals(data.reports).quantity} suất ·{" "}
                      {money(totals(data.reports).money)}
                    </p>
                    <p>
                      Chưa thanh toán:{" "}
                      <strong>
                        {money(
                          totals(data.reports.filter((o) => !o.paid)).money,
                        )}
                      </strong>
                    </p>
                    <p className="muted">Thống kê tối đa 5.000 đơn gần nhất.</p>
                    <button onClick={exportCSV}>Xuất CSV (Excel)</button>
                    <button
                      onClick={() =>
                        void copy(
                          message(
                            date,
                            data.orders.filter((o) => !o.paid),
                          ),
                        )
                      }
                    >
                      Copy người chưa thanh toán hôm nay
                    </button>
                  </section>
                </div>
              )}
            </>
          )}
          <footer>
            CƠM TRƯA 365 <span>•</span> Bữa trưa ngon, kết nối cả nhóm{" "}
            <Leaf size={14} />
          </footer>
        </div>
      </main>
      {toast && (
        <div
          key={toast.id}
          role={toast.kind === "error" ? "alert" : "status"}
          aria-live={toast.kind === "error" ? "assertive" : "polite"}
          className={`toast toast-${toast.kind}${toastVisible ? " is-visible" : ""}`}
          data-toast-id={toast.id}
        >
          {toast.kind === "success" ? <CircleCheck size={19} /> :
            toast.kind === "error" ? <CircleAlert size={19} /> :
              toast.kind === "warning" ? <TriangleAlert size={19} /> : <Info size={19} />}
          <span className="toast-message">{toast.message}</span>
          <button type="button" aria-label="Đóng thông báo" onClick={dismissToast}>×</button>
        </div>
      )}
    </div>
  );
}
