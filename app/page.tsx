"use client";
import Link from "next/link";
import { useState, useEffect, useCallback, useRef, memo } from "react";
import {
  Utensils,
  ClipboardList,
  Dices,
  History,
  Settings,
  Plus,
  ArrowRight,
  Sun,
  Moon,
  Users,
  Leaf,
  Copy,
  Check,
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
  portionKey,
  Portion,
} from "@/lib/domain";
import {
  wheelColor,
  wheelEasing,
  wheelNeedleAmplitude,
  advanceWheelNeedle,
  wheelTargetRotation,
  wheelBoundaryCrossings,
  eligibleWheelCandidates,
} from "@/lib/wheel";
import {
  duplicateOrderedMemberNames,
  matchesMemberSearch,
  uniqueMemberChoices,
} from "@/lib/members";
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
type State = {
  admin: boolean;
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
  history: { id: string; date: string; name: string }[];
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
  ["Vòng quay", Dices],
  ["Lịch sử", History],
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
const wheelSectorPath = (index: number, count: number) => {
  const step = 360 / count;
  const start = ((-90 + index * step) * Math.PI) / 180;
  const end = ((-90 + (index + 1) * step) * Math.PI) / 180;
  const x1 = 200 + 170 * Math.cos(start);
  const y1 = 200 + 170 * Math.sin(start);
  const x2 = 200 + 170 * Math.cos(end);
  const y2 = 200 + 170 * Math.sin(end);
  return `M 200 200 L ${x1} ${y1} A 170 170 0 ${step > 180 ? 1 : 0} 1 ${x2} ${y2} Z`;
};
const wheelLabelLines = (name: string, limit: number) => {
  const words = name.trim().split(/\s+/);
  const first = words.shift() || "";
  let line1 = first.length > limit ? `${first.slice(0, limit - 1)}…` : first;
  while (words.length && line1.length + words[0].length + 1 <= limit)
    line1 += ` ${words.shift()}`;
  if (!words.length) return [line1];
  let line2 = words.join(" ");
  if (line2.length > limit) line2 = `${line2.slice(0, limit - 1)}…`;
  return [line1, line2];
};
type WheelRequest = { id: number; candidates: Member[]; winnerId: string };
const WheelV3 = memo(function WheelV3({
  candidates,
  request,
  onFinish,
}: {
  candidates: Member[];
  request: WheelRequest | null;
  onFinish: (winner: string) => void;
}) {
  const rotorRef = useRef<HTMLDivElement>(null);
  const needleRef = useRef<HTMLDivElement>(null);
  const rotationRef = useRef(0);
  useEffect(() => {
    if (!request) return;
    const count = request.candidates.length;
    const winnerIndex = request.candidates.findIndex(
      (candidate) => candidate.id === request.winnerId,
    );
    if (!count || winnerIndex < 0) return;
    const step = 360 / count;
    const start = rotationRef.current;
    const target = wheelTargetRotation(start, count, winnerIndex);
    if (target === null) return;
    const rotorLayer = rotorRef.current;
    const needleLayer = needleRef.current;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) {
      rotationRef.current = target;
      if (rotorLayer) rotorLayer.style.transform = `rotateZ(${target}deg)`;
      if (needleLayer) needleLayer.style.transform = "rotateZ(0deg)";
      onFinish(request.candidates[winnerIndex].name);
      return;
    }

    const duration = 5600;
    const peakSpeed = ((target - start) * 2.65) / duration;
    if (rotorLayer) rotorLayer.style.willChange = "transform";
    if (needleLayer) needleLayer.style.willChange = "transform";
    let startedAt: number | null = null;
    let previousAt: number | null = null;
    let previousAngle = start;
    let crossed = Math.floor(start / step);
    let needleAt: number | null = null;
    let needleMotion = { angle: 0, velocity: 0 };
    let frame = 0;
    const animate = (timestamp: number) => {
      if (startedAt === null) startedAt = timestamp;
      const elapsed = timestamp - startedAt;
      const progress = Math.min(1, elapsed / duration);
      const eased = wheelEasing(progress);
      const angle = start + (target - start) * eased;
      const frameGap = previousAt === null ? 0 : timestamp - previousAt;
      const crossings = wheelBoundaryCrossings(
        previousAngle,
        angle,
        previousAt ?? timestamp,
        timestamp,
        step,
        crossed,
      );
      if (frameGap > 160) {
        const latest = crossings.at(-1);
        needleMotion = { angle: 0, velocity: 0 };
        needleAt = timestamp;
        crossed = Math.floor(angle / step);
        if (latest && timestamp - latest.time <= 60)
          needleMotion = advanceWheelNeedle(
            needleMotion,
            0,
            wheelNeedleAmplitude(latest.speed, peakSpeed),
          );
      } else {
        for (const crossing of crossings) {
          needleMotion = advanceWheelNeedle(
            needleMotion,
            crossing.time - (needleAt ?? crossing.time),
            wheelNeedleAmplitude(crossing.speed, peakSpeed),
          );
          needleAt = crossing.time;
          crossed = crossing.segment;
        }
      }
      rotationRef.current = angle;
      if (rotorLayer) rotorLayer.style.transform = `rotateZ(${angle}deg)`;
      needleMotion = advanceWheelNeedle(
        needleMotion,
        timestamp - (needleAt ?? timestamp),
      );
      needleAt = timestamp;
      if (needleLayer) needleLayer.style.transform = `rotateZ(${needleMotion.angle}deg)`;
      previousAngle = angle;
      previousAt = timestamp;
      if (progress < 1) frame = requestAnimationFrame(animate);
      else {
        rotationRef.current = target;
        if (rotorLayer) {
          rotorLayer.style.transform = `rotateZ(${target}deg)`;
          rotorLayer.style.willChange = "auto";
        }
        if (needleLayer) needleLayer.style.willChange = "auto";
        if (needleMotion.angle !== 0 || needleMotion.velocity !== 0)
          frame = requestAnimationFrame(animate);
        else {
          if (needleLayer) needleLayer.style.transform = "rotateZ(0deg)";
          onFinish(request.candidates[winnerIndex].name);
        }
      }
    };
    frame = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(frame);
      if (rotorLayer) rotorLayer.style.willChange = "auto";
      if (needleLayer) needleLayer.style.willChange = "auto";
    };
  }, [request, onFinish]);

  const count = candidates.length;
  const fontSize = count <= 5 ? 15 : count <= 10 ? 13 : count <= 20 ? 11 : 10;
  const limit = count <= 5 ? 16 : count <= 10 ? 13 : count <= 20 ? 10 : 8;
  const radius = count <= 5 ? 124 : count <= 10 ? 118 : 112;
  return (
    <div
      className="wheel-v3-art"
      role="img"
      aria-label={count ? `Vòng quay gồm ${count} người tham gia` : "Vòng quay chưa có người tham gia"}
    >
      <svg className="wheel-v3-shell" viewBox="0 0 400 400" aria-hidden="true">
        <circle cx="200" cy="200" r="191" fill="#fffaf1" stroke="#e9e9df" />
        <circle cx="200" cy="200" r="181" fill="#fff" />
        {Array.from({ length: 48 }, (_, index) => {
          const angle = ((index * 7.5 - 90) * Math.PI) / 180;
          return (
            <circle
              key={`bead-${index}`}
              cx={200 + 185 * Math.cos(angle)}
              cy={200 + 185 * Math.sin(angle)}
              r={index % 4 === 0 ? 2.2 : 1.5}
              fill={index % 4 === 0 ? "#e5b985" : "#eedbc4"}
            />
          );
        })}
        <circle cx="200" cy="200" r="34" fill="#fff8e9" stroke="#e9d9bd" />
        <path
          d="M190 186v19m5-19v19m-10-12h10m-5 12v10m20-29v29m0-29c-5 3-6 10-6 15h6"
          fill="none"
          stroke="#294238"
          strokeWidth="2.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="wheel-v3-rotor-layer" ref={rotorRef}>
        <svg className="wheel-v3-rotor" viewBox="0 0 400 400" aria-hidden="true">
          {count === 1 ? (
            <circle cx="200" cy="200" r="170" fill={wheelColor(0)} stroke="#fff" strokeWidth="2.2" />
          ) : (
            candidates.map((candidate, index) => (
              <path
                key={candidate.id}
                d={wheelSectorPath(index, count)}
                fill={wheelColor(index)}
                stroke="#fff"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
            ))
          )}
          {candidates.map((candidate, index) => {
            const mid = -90 + (index + 0.5) * (360 / count);
            const radians = (mid * Math.PI) / 180;
            const x = 200 + radius * Math.cos(radians);
            const y = 200 + radius * Math.sin(radians);
            let labelRotation = mid + 90;
            if (labelRotation > 90 && labelRotation < 270) labelRotation += 180;
            const lines = wheelLabelLines(candidate.name, limit);
            return (
              <text
                key={`name-${candidate.id}`}
                x={x}
                y={y - ((lines.length - 1) * fontSize * 0.56)}
                textAnchor="middle"
                dominantBaseline="middle"
                transform={`rotate(${labelRotation} ${x} ${y})`}
                fontSize={fontSize}
                fontWeight="700"
                fill="#294238"
                letterSpacing=".05"
              >
                <title>{candidate.name}</title>
                {lines.map((line, lineIndex) => (
                  <tspan key={`${candidate.id}-${lineIndex}`} x={x} dy={lineIndex ? fontSize * 1.12 : 0}>
                    {line}
                  </tspan>
                ))}
              </text>
            );
          })}
        </svg>
      </div>
      <div className="wheel-v3-needle-layer" ref={needleRef}>
        <svg viewBox="0 0 400 400" aria-hidden="true">
          <g transform="translate(177.04 -6) scale(.82)">
            <path
              d="M28 52 8.3 17.2A10 10 0 0 1 17 2h22a10 10 0 0 1 8.7 15.2Z"
              fill="#304638"
              stroke="#fff8e9"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            <circle cx="28" cy="13" r="4" fill="#f9b16c" />
          </g>
        </svg>
      </div>
    </div>
  );
});
const sortMenuItems = <T extends { category: string; standalone: boolean }>(
  items: T[],
) =>
  [...items].sort(
    (a, b) =>
      (a.standalone ? 99 : (menuCategoryOrder[a.category] ?? 6)) -
      (b.standalone ? 99 : (menuCategoryOrder[b.category] ?? 6)),
  );
export default function Home() {
  const [date, setDate] = useState(today()),
    [tab, setTab] = useState("Đặt cơm"),
    [data, setData] = useState<State | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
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
    [names, setNames] = useState(""),
    [excluded, setExcluded] = useState<string[]>([]),
    [reason, setReason] = useState("");
  const [spin, setSpin] = useState<{
      spin: string;
      winner: Member;
      candidates: Member[];
    } | null>(null),
    [spinning, setSpinning] = useState(false),
    [now, setNow] = useState(() => Date.now());
  const [wheelRequest, setWheelRequest] = useState<WheelRequest | null>(null);
  const wheelRequestId = useRef(0);
  const dateRef = useRef(date);
  const previousItemsRef = useRef<Item[]>([]);
  useEffect(() => {
    dateRef.current = date;
  }, [date]);
  useEffect(() => {
    const previous = previousItemsRef.current;
    const current = data?.items ?? [];
    if (previous.length) {
      const remap = (id: string) => {
        const available = current.filter((item) => !item.sold_out);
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
        previous && document.activeElement?.closest("[data-settings]")
          ? { ...v, settings: previous.settings }
          : v,
      );
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api, date]);
  useEffect(() => {
    const saved = localStorage.getItem("member");
    if (saved) queueMicrotask(() => setMember(saved));
    queueMicrotask(() => void refresh());
    const timer = setInterval(() => void refresh(), 4000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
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
    setNotice("");
    try {
      const result = await api(action, body);
      await refresh();
      setNotice(success);
      return result;
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Đã sao chép danh sách. Bạn có thể dán vào Zalo!");
    } catch {
      setNotice(
        "Không đọc được clipboard. Hãy chọn và sao chép văn bản trong ô xem trước.",
      );
    }
  }
  async function setDishImageFile(index: number, file: Blob) {
    const dish = draft[index];
    if (!dish?.name.trim()) {
      setNotice("Nhập tên món trước khi dán ảnh.");
      return;
    }
    if (busy) return;
    setBusy(true);
    setNotice("Đang tối ưu ảnh…");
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
      setNotice("Đã tự lưu ảnh vào menu và kho món.");
    } catch (error) {
      setNotice(
        `Chưa lưu được ảnh: ${(error as Error).message}. Vui lòng dán lại để thử lại.`,
      );
    } finally {
      setBusy(false);
      URL.revokeObjectURL(url);
    }
  }
  const stats = totals(data?.orders || []),
    mine = data?.orders.find((o) => o.member_id === member),
    noTodayMenu = date === today() && !data?.menu,
    menuLocked = !data?.menu || data.menu.status !== "open",
    pastCutoff = !!data?.menu && new Date(data.menu.cutoff).getTime() <= now;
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
        Math.max(
          data?.menu?.price || 0,
          ...p.items.map(
            (id) => data?.items.find((i) => i.id === id)?.price || 0,
          ),
        ),
    0,
  );
  const pendingItemIds = pending.flatMap((portion) => portion.items);
  const selectedHasStandalone = pendingItemIds.some(
    (id) => data?.items.find((item) => item.id === id)?.standalone,
  );
  const selectedHasMeal = pendingItemIds.some(
    (id) => !data?.items.find((item) => item.id === id)?.standalone,
  );
  const invalidMixedSelection = selectedHasStandalone && selectedHasMeal;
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
  const candidates = spin
    ? spin.candidates
    : eligibleWheelCandidates(
        data?.members || [],
        new Set(data?.orders.map((order) => order.member_id) || []),
        excluded,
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
  async function spinWheel() {
    if (busy || spinning) return;
    setBusy(true);
    try {
      const v = await api("spin", { excluded, reason });
      if (!Array.isArray(v.candidates) || !v.candidates.length)
        throw Error("Vòng quay chưa có người tham gia.");
      const winnerIndex = v.candidates.findIndex(
        (candidate: Member) => candidate.id === v.winner.id,
      );
      if (winnerIndex < 0)
        throw Error("Kết quả vòng quay không hợp lệ. Vui lòng thử lại.");
      setSpin(v);
      setSpinning(true);
      setWheelRequest({
        id: ++wheelRequestId.current,
        candidates: v.candidates,
        winnerId: v.winner.id,
      });
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const handleWheelFinish = useCallback((winner: string) => {
    setSpinning(false);
    setNotice(`🎉 ${winner} là đại sứ cơm trưa hôm nay!`);
  }, []);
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
              className={tab === label ? "active" : ""}
              onClick={() =>
                label === "Menu hôm nay" ? editMenu() : setTab(label)
              }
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
          {notice && (
            <div role="status" className="toast" onClick={() => setNotice("")}>
              {notice}
              <button aria-label="Đóng thông báo">×</button>
            </div>
          )}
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
                  <h1>
                    {tab === "Đặt cơm"
                      ? `Chào ${data.members.find((m) => m.id === member)?.name || "bạn"}, hôm nay ăn gì?`
                      : tab === "Vòng quay"
                        ? "Hôm nay ai đi lấy cơm?"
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
                <input
                  aria-label="Ngày đặt cơm"
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setData((previous) =>
                      previous
                        ? { ...previous, menu: null, items: [], orders: [] }
                        : previous,
                    );
                    setCart([]);
                    setSelected([]);
                    setSpin(null);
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
                <>
                  <section className="banner">
                    <div>
                      <span className="pill">
                        {menuLocked
                          ? "Đã đóng đăng ký"
                          : pastCutoff
                            ? "⚠ Đã quá giờ chốt · vẫn nhận đơn"
                            : "● Đang nhận đăng ký"}
                      </span>
                      <h2>Một bữa trưa ngon đang chờ bạn 🍱</h2>
                      <p>
                        Chọn món yêu thích, phần còn lại để Cơm Trưa 365 lo!
                      </p>
                    </div>
                    <div className="deadline">
                      <small>THỜI GIAN CÒN LẠI</small>
                      <strong>
                        {data.menu && !pastCutoff && !menuLocked
                          ? `${Math.floor(
                              (new Date(data.menu.cutoff).getTime() - now) /
                                3600000,
                            )
                              .toString()
                              .padStart(
                                2,
                                "0",
                              )} : ${Math.floor((new Date(data.menu.cutoff).getTime() - now) / 60000) % 60}`
                          : "— : —"}
                      </strong>
                      <span>
                        Chốt đơn lúc{" "}
                        {data.menu
                          ? new Date(data.menu.cutoff).toLocaleTimeString(
                              "vi-VN",
                              {
                                timeZone: "Asia/Ho_Chi_Minh",
                                hour: "2-digit",
                                minute: "2-digit",
                              },
                            )
                          : data.settings.cutoff}
                      </span>
                      {data.menu && menuLocked && (
                        <button
                          className="reopen-button"
                          disabled={busy}
                          onClick={() =>
                            void run(
                              "status",
                              { status: "open" },
                              "Đã mở lại đăng ký thêm 1 giờ",
                            )
                          }
                        >
                          Mở lại thêm 1 giờ
                        </button>
                      )}
                    </div>
                  </section>
                  {pastCutoff && !menuLocked && (
                    <div className="late-warning" role="status">
                      ⚠ Bạn vẫn có thể đặt cơm, nhưng đơn sau giờ chốt sẽ làm
                      tăng xác suất được chọn đi mua cơm.
                    </div>
                  )}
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
                                className={
                                  "food card " +
                                  (selected.includes(item.id!)
                                    ? "selected"
                                    : "")
                                }
                                onClick={() =>
                                  setSelected((s) =>
                                    s.includes(item.id!)
                                      ? s.filter((id) => id !== item.id)
                                      : [...s, item.id!],
                                  )
                                }
                              >
                                <div className="food-art">
                                  {item.image_url ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={item.image_url} alt="" />
                                  ) : (
                                    <span>
                                      {item.standalone ? (
                                        <ShoppingBag size={24} />
                                      ) : item.category === "Món rau" ? (
                                        "🥬"
                                      ) : item.category === "Món canh" ? (
                                        "🥣"
                                      ) : item.category === "Tráng miệng" ? (
                                        "🍮"
                                      ) : (
                                        "🍱"
                                      )}
                                    </span>
                                  )}
                                  <b>{String(i + 1).padStart(2, "0")}</b>
                                  <span className="checkbox">
                                    {selected.includes(item.id!) && (
                                      <Check size={16} />
                                    )}
                                  </span>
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
                          <button key={n} onClick={() => setNote(n)}>
                            {n}
                          </button>
                        ))}
                      </div>
                      <button
                        disabled={!selected.length || invalidMixedSelection}
                        onClick={() => {
                          setCart(pending);
                          setSelected([]);
                          setNote("");
                          setQuantity(1);
                        }}
                      >
                        <Plus size={16} /> Thêm tổ hợp suất khác
                      </button>
                      {invalidMixedSelection && (
                        <div className="inline-warning">
                          Món mua lẻ không thể gọi chung với món trong suất cơm.
                          Hãy chọn riêng một loại.
                        </div>
                      )}
                      <div className="total">
                        <span>Tổng dự kiến</span>
                        <strong>{money(estimated)}</strong>
                      </div>
                      <button
                        className="primary wide"
                        disabled={
                          busy ||
                          menuLocked ||
                          !selectedMember ||
                          !pending.length ||
                          invalidMixedSelection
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
                    </section>
                  </div>
                </>
              )}
              {tab === "Menu hôm nay" && (
                <section className="card editor">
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
                          setNotice("Vui lòng dán thủ công vào ô văn bản.");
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
                          setNotice(
                            p.warnings.join("\n") ||
                              `Đã tìm thấy ${p.items.length} món`,
                          );
                        } catch (e) {
                          setNotice((e as Error).message);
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
                      <span>{i + 1}</span>
                      <div className="draft-thumb">
                        {it.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={it.image_url} alt="" />
                        ) : (
                          "🍱"
                        )}
                      </div>
                      <input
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
                          <option key={c}>{c}</option>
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
                              setNotice(
                                "Clipboard không có ảnh. Hãy chọn Sao chép hình ảnh hoặc chụp màn hình, rồi Ctrl+V tại ô này.",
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
                      <label>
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
                      <label>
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
                <section className="card editor">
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
              {tab === "Vòng quay" && (
                <section className="card wheel-panel">
                  <div className="wheel-v3-layout">
                    <div className="wheel-v3-stage">
                      <WheelV3
                        candidates={candidates}
                        request={wheelRequest}
                        onFinish={handleWheelFinish}
                      />
                    </div>
                    <div className="wheel-v3-controls">
                      <span className="eyebrow">ĐẠI SỨ CƠM TRƯA</span>
                      <h2>Chọn người may mắn</h2>
                      <p>Vòng quay ưu tiên người ít lần đi lấy cơm đã xác nhận.</p>
                      <div className="wheel-v3-participants" aria-live="polite">
                        {candidates.length ? (
                          candidates.map((candidate, index) => (
                            <span className="wheel-v3-chip" key={candidate.id} title={candidate.name}>
                              <i style={{ background: wheelColor(index) }} />
                              {candidate.name}
                            </span>
                          ))
                        ) : (
                          <p className="wheel-v3-empty">Chưa có người đăng ký đủ điều kiện hôm nay.</p>
                        )}
                      </div>
                      <button
                        className="primary wheel-v3-spin"
                        disabled={busy || spinning || !candidates.length}
                        onClick={() => void spinWheel()}
                      >
                        <Dices size={19} />
                        {spinning ? "ĐANG QUAY…" : "QUAY NGAY"}
                      </button>
                      {spin && !spinning && (
                        <div className="wheel-v3-result" aria-live="polite">
                          <div className="wheel-v3-confetti" aria-hidden="true">
                            {Array.from({ length: 10 }, (_, index) => (
                              <i
                                key={index}
                                style={{
                                  left: `${8 + ((index * 37) % 84)}%`,
                                  top: `${12 + ((index * 19) % 64)}%`,
                                  background: wheelColor(index),
                                  animationDelay: `${(index % 5) * 45}ms`,
                                }}
                              />
                            ))}
                          </div>
                          <span className="eyebrow">NGƯỜI ĐƯỢC CHỌN</span>
                          <h3>🎉 {spin.winner.name}</h3>
                          <div>
                            <button
                              className="primary"
                              disabled={busy}
                              onClick={() => void run("confirm", { spin: spin.spin })}
                            >
                              Xác nhận đi lấy cơm
                            </button>
                            <button
                              onClick={() =>
                                void copy(`Hôm nay ${spin.winner.name} đi lấy cơm cho cả nhóm!`)
                              }
                            >
                              Copy kết quả
                            </button>
                          </div>
                        </div>
                      )}
                      <label className="wheel-v3-reason">
                        Lý do quay lại
                        <input value={reason} onChange={(e) => setReason(e.target.value)} />
                      </label>
                      <details className="wheel-v3-exclusions">
                        <summary>Loại trừ người bận / nghỉ phép</summary>
                        <div>
                          {data.members
                            .filter(
                              (m) =>
                                m.active &&
                                data.orders.some((order) => order.member_id === m.id),
                            )
                            .map((m) => (
                              <label key={m.id}>
                                <input
                                  type="checkbox"
                                  checked={excluded.includes(m.id)}
                                  onChange={(e) =>
                                    setExcluded(
                                      e.target.checked
                                        ? [...excluded, m.id]
                                        : excluded.filter((id) => id !== m.id),
                                    )
                                  }
                                />
                                {m.name}
                              </label>
                            ))}
                        </div>
                      </details>
                    </div>
                  </div>
                </section>
              )}
              {tab === "Lịch sử" && (
                <section className="card editor">
                  <h2>Lịch sử người lấy cơm</h2>
                  {data.history.length ? (
                    data.history.map((h) => (
                      <div className="order-row" key={h.id}>
                        <span>{String(h.date).slice(0, 10)}</span>
                        <strong>{h.name}</strong>
                        <span className="pill">Đã xác nhận</span>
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
              {tab === "Thêm" && (
                <div className="more-grid">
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
                        {data.dishCatalog.map((dish, index) => (
                          <div className="catalog-row" key={dish.id}>
                            <strong>{dish.name}</strong>
                            <select
                              value={dish.category}
                              onChange={(e) =>
                                setData({
                                  ...data,
                                  dishCatalog: data.dishCatalog.map(
                                    (item, i) =>
                                      i === index
                                        ? { ...item, category: e.target.value }
                                        : item,
                                  ),
                                })
                              }
                            >
                              {categories.map((category) => (
                                <option key={category}>{category}</option>
                              ))}
                            </select>
                            <input
                              type="url"
                              placeholder="URL ảnh"
                              value={dish.image_url || ""}
                              onChange={(e) =>
                                setData({
                                  ...data,
                                  dishCatalog: data.dishCatalog.map(
                                    (item, i) =>
                                      i === index
                                        ? {
                                            ...item,
                                            image_url: e.target.value || null,
                                          }
                                        : item,
                                  ),
                                })
                              }
                            />
                            <input
                              type="number"
                              min={0}
                              placeholder="Giá"
                              value={dish.price ?? ""}
                              onChange={(e) =>
                                setData({
                                  ...data,
                                  dishCatalog: data.dishCatalog.map(
                                    (item, i) =>
                                      i === index
                                        ? {
                                            ...item,
                                            price: e.target.value
                                              ? Number(e.target.value)
                                              : null,
                                          }
                                        : item,
                                  ),
                                })
                              }
                            />
                            <label>
                              <input
                                type="checkbox"
                                checked={dish.standalone}
                                onChange={(e) =>
                                  setData({
                                    ...data,
                                    dishCatalog: data.dishCatalog.map(
                                      (item, i) =>
                                        i === index
                                          ? {
                                              ...item,
                                              standalone: e.target.checked,
                                            }
                                          : item,
                                    ),
                                  })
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
                          onClick={() =>
                            void run("dish-catalog", {
                              dishes: data.dishCatalog,
                            })
                          }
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
    </div>
  );
}
