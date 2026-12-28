export const categories = [
  "Món chính",
  "Món phụ",
  "Món rau",
  "Món canh",
  "Tráng miệng",
  "Món khác",
];
export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
export const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(
    new Date(),
  );
export function parseMenu(text: string, base = today()) {
  const warnings: string[] = [];
  const match = text.match(/(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})/);
  let date = base;
  if (match) {
    date = `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
    if (
      Number.isNaN(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      throw new Error("Ngày không hợp lệ");
  } else if (fold(text).includes("ngay mai"))
    date = new Date(Date.parse(base + "T12:00:00+07:00") + 86400000)
      .toISOString()
      .slice(0, 10);
  const weekday = fold(text).match(/thu\s*([2-7])/);
  if (
    weekday &&
    new Date(date + "T12:00:00+07:00").getUTCDay() + 1 !== Number(weekday[1])
  )
    warnings.push("Thứ trong tiêu đề không khớp ngày. Vui lòng kiểm tra.");
  const seen = new Set<string>();
  const items = text
    .split(/\r?\n/)
    .map((s) =>
      s
        .replace(/\/-[a-z]+/gi, "")
        .replace(/\p{Extended_Pictographic}|\uFE0F/gu, "")
        .replace(/^\s*\d+\s*[.)/\-:]+\s*/, "")
        .replace(/^\s*[-•*]+\s*/, "")
        .replace(/\s+/g, " ")
        .replace(/\s*\+\s*/g, " + ")
        .replace(/\s*,\s*/g, ", ")
        .trim()
        .replace(/[.;]+$/, ""),
    )
    .filter(
      (s) => s && !/thuc don|ngay mai|hom nay|menu|^thu\s*\d/.test(fold(s)),
    )
    .map((name) => {
      name = name[0].toUpperCase() + name.slice(1);
      const key = fold(name);
      if (seen.has(key)) warnings.push(`Món trùng: ${name}`);
      seen.add(key);
      const k = fold(name);
      return {
        name,
        category: /^canh/.test(k)
          ? "Món canh"
          : /^che|^trai cay|^hoa qua/.test(k)
            ? "Tráng miệng"
            : /^rau/.test(k)
              ? "Món rau"
              : "Món chính",
        price: null as number | null,
        sold_out: false,
        standalone: false,
        image_url: null,
      };
    });
  return { date, items, warnings };
}
export type Portion = {
  items: string[];
  quantity: number;
  note: string;
  price?: number;
  names?: string[];
};
export function portionPrice(
  basePrice: number,
  items: readonly { price: number | null; standalone: boolean }[],
) {
  const mealItems = items.filter((item) => !item.standalone);
  const mealPrice = mealItems.length
    ? Math.max(basePrice, ...mealItems.map((item) => item.price ?? 0))
    : 0;
  const standalonePrice = items
    .filter((item) => item.standalone)
    .reduce((sum, item) => sum + (item.price || basePrice), 0);
  return mealPrice + standalonePrice;
}
export function portionKey(portion: Portion) {
  const names = (portion.names || []).map((name) => fold(name.trim())).filter(Boolean);
  const dishes = names.length ? names.sort() : [...portion.items].sort();
  return `${dishes.join("|")}::${fold(portion.note.trim())}`;
}
export function totals(orders: { portions: Portion[] }[]) {
  return orders.reduce(
    (a, o) => {
      for (const p of o.portions) {
        a.quantity += p.quantity;
        a.money += p.quantity * (p.price || 0);
      }
      return a;
    },
    { quantity: 0, money: 0 },
  );
}
export function message(
  date: string,
  orders: { name: string; portions: Portion[] }[],
) {
  const grouped = new Map<
    string,
    { people: string[]; names: string[]; quantity: number; note: string }
  >();
  for (const order of orders)
    for (const portion of order.portions) {
      const names = portion.names || [];
      const key = portionKey(portion);
      const current = grouped.get(key);
      if (current) {
        if (!current.people.includes(order.name))
          current.people.push(order.name);
        current.quantity += portion.quantity;
      } else
        grouped.set(key, {
          people: [order.name],
          names,
          quantity: portion.quantity,
          note: portion.note,
        });
    }
  const t = totals(orders);
  const lines = [...grouped.values()].map(
    (p, i) =>
      `${i + 1}. ${p.people.join("+")}: ${p.names.join(" + ")} ×${p.quantity}${p.note ? ` (${p.note})` : ""}`,
  );
  return `🍱 ĐĂNG KÝ CƠM TRƯA ${date.split("-").reverse().join("/")}\n\n${lines.join("\n")}\n\n👥 ${orders.length} người · 🍚 ${t.quantity} suất\n💰 ${t.money.toLocaleString("vi-VN")}đ`;
}
