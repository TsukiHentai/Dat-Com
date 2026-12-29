import { shiftMonth, type MonthlyMeals } from "./calendar";
import type { db } from "./db";

export async function readMealMonth(sql: ReturnType<typeof db>, groupId: string, start: string) {
  const end = shiftMonth(start, 1);
  // Keep buyers separate from orders so two buyers never double the portion count.
  const rows = await sql`WITH month_menus AS (
    SELECT id,date FROM menus WHERE group_id=${groupId} AND date>=${start} AND date<${end}
  ), buyers AS (
    SELECT pickup_date AS day,member_id FROM pickup_assignments
    WHERE group_id=${groupId} AND pickup_date>=${start} AND pickup_date<${end}
    UNION
    SELECT me.date,p.member_id FROM month_menus me JOIN pickup_history p ON p.menu_id=me.id
  ), participants AS (
    SELECT day,member_id,NULL::int AS quantity FROM buyers
    UNION ALL
    SELECT me.date,o.member_id,
      (SELECT coalesce(sum((p->>'quantity')::int),0)::int FROM jsonb_array_elements(o.portions) p)
    FROM month_menus me JOIN orders o ON o.menu_id=me.id
  )
  SELECT to_char(p.day,'YYYY-MM-DD') AS day,m.name,p.quantity
  FROM participants p JOIN members m ON m.id=p.member_id
  WHERE m.group_id=${groupId} ORDER BY p.day,m.name,m.id`;

  const meals: MonthlyMeals = {};
  for (const { day, name, quantity } of rows) {
    const meal = meals[day] ??= { quantity: 0, diners: [], buyers: [] };
    if (quantity === null) meal.buyers.push(name);
    else if (quantity > 0) {
      meal.quantity += quantity;
      meal.diners.push(name);
    }
  }
  return meals;
}
