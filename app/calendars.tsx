import {
  useEffect, useId, useRef, useState,
  type KeyboardEvent, type ReactNode,
} from "react";
import {
  CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Plus,
  ShoppingBag, UserPlus, Users, Utensils,
} from "lucide-react";
import { monthDays, monthStart, shiftIsoDate, shiftMonth, vietnamDate, type MonthlyMeals } from "@/lib/calendar";
import "./calendars.css";

const weekdays = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const formatDay = (day: string) => day.split("-").reverse().join("/");
const formatMonth = (month: string) => `Tháng ${Number(month.slice(5, 7))} năm ${month.slice(0, 4)}`;

function roomAround(anchor: HTMLElement, height: number) {
  const rect = anchor.getBoundingClientRect();
  const above = rect.top - 16;
  const below = window.innerHeight - rect.bottom - (window.innerWidth <= 580 ? 88 : 16);
  const up = below < height && above > below;
  return { up, maxHeight: Math.max(100, Math.min(height, up ? above : below)) };
}

function useDropdown(height: number) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<ReturnType<typeof roomAround> | null>(null);
  useEffect(() => {
    if (!position) return;
    function outside(event: Event) {
      if (!trigger.current?.parentElement?.contains(event.target as Node)) setPosition(null);
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [position]);

  function close() {
    setPosition(null);
    trigger.current?.focus({ preventScroll: true });
  }
  function show() {
    if (trigger.current) setPosition(roomAround(trigger.current, height));
  }
  return {
    close,
    trigger: {
      ref: trigger, "aria-expanded": !!position, "aria-controls": position ? id : undefined,
      onClick: () => position ? close() : show(),
      onKeyDown(event: KeyboardEvent) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          show();
        }
      },
    },
    popup: position && {
      id, className: `cal-popup${position.up ? " cal-above" : ""}`,
      style: { maxHeight: position.maxHeight },
    },
    onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && position) {
        event.preventDefault();
        close();
      }
    },
  };
}

type Person = { id: string; name: string; avatar?: string | null };

export function PickupPicker({ label, members, disabled, onPick }: {
  label: string; members: Person[]; disabled: boolean; onPick: (id: string) => void;
}) {
  const menu = useDropdown(272);
  return (
    <div className="cal cal-members" onKeyDown={menu.onKeyDown}>
      <button type="button" {...menu.trigger} className="cal-trigger" aria-label={label}
        aria-haspopup="menu" disabled={disabled || !members.length}>
        <UserPlus size={15} />
        {members.length ? "Chọn thành viên" : "Đã đủ thành viên"}
        <ChevronDown size={15} />
      </button>
      {menu.popup && !!members.length && (
        <div {...menu.popup} role="menu" aria-label={label} onKeyDown={(event) => {
          const list = Array.from(event.currentTarget.querySelectorAll("button"));
          const index = list.indexOf(event.target as HTMLButtonElement);
          const next = {
            ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: list.length - 1,
          }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          list[(next + list.length) % list.length].focus();
        }}>
          {members.map((person, i) => (
            <button key={person.id} role="menuitem" type="button" autoFocus={i === 0}
              tabIndex={-1} disabled={disabled} onClick={() => {
                menu.close();
                onPick(person.id);
              }}>
              <span aria-hidden="true">{person.avatar || person.name[0]}</span>
              {person.name}
              <Plus size={15} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Days({ month, children }: { month: string; children: (day: string) => ReactNode }) {
  const offset = (new Date(month + "T00:00:00Z").getUTCDay() + 6) % 7;
  return (
    <div className="cal-grid">
      {weekdays.map((d) => <span className="cal-weekday" aria-hidden="true" key={d}>{d}</span>)}
      {offset > 0 && <span aria-hidden="true" style={{ gridColumn: `span ${offset}` }} />}
      {monthDays(month).map(children)}
    </div>
  );
}

export function DatePicker({ value, onChange }: { value: string; onChange: (day: string) => void }) {
  const menu = useDropdown(400);
  const centered = menu.popup && menu.popup.style.maxHeight < 390;
  return (
    <div className="cal cal-date" onKeyDown={menu.onKeyDown}>
      <button type="button" {...menu.trigger} className="cal-trigger" aria-haspopup="dialog"
        aria-label={`Ngày đặt cơm, ${formatDay(value)}`}>
        <CalendarDays size={17} /> {formatDay(value)} <ChevronDown size={15} />
      </button>
      {menu.popup && (
        <div {...menu.popup} role="dialog" aria-label="Chọn ngày đặt cơm"
          data-centered={centered || undefined} style={centered ? undefined : menu.popup.style}>
          <DatePanel value={value} choose={(day) => { menu.close(); onChange(day); }} />
        </div>
      )}
    </div>
  );
}

function DatePanel({ value, choose }: { value: string; choose: (day: string) => void }) {
  const [cursor, setCursor] = useState(value);
  const [pickMonth, setPickMonth] = useState(false);
  const month = monthStart(cursor);
  const today = vietnamDate();
  const year = month.slice(0, 4);
  const move = (delta: number) => setCursor(shiftMonth(month, delta * (pickMonth ? 12 : 1)));

  function navigate(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    const next = shiftIsoDate(day, delta);
    setCursor(next);
    // Crossing a month mounts a fresh grid with the new cursor focused.
    event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus();
  }

  return (
    <>
      <div className="cal-bar">
        <button type="button" onClick={() => move(-1)} aria-label={pickMonth ? "Năm trước" : "Tháng trước"}>
          <ChevronLeft size={17} />
        </button>
        <button type="button" onClick={() => setPickMonth(!pickMonth)} aria-expanded={pickMonth}>
          {pickMonth ? year : formatMonth(month)} <ChevronDown size={14} />
        </button>
        <button type="button" onClick={() => move(1)} aria-label={pickMonth ? "Năm sau" : "Tháng sau"}>
          <ChevronRight size={17} />
        </button>
      </div>
      {pickMonth ? (
        <div className="cal-months">
          {Array.from({ length: 12 }, (_, i) => {
            const first = `${year}-${String(i + 1).padStart(2, "0")}-01`;
            return (
              <button type="button" key={first} aria-pressed={first === month}
                onClick={() => { setCursor(first); setPickMonth(false); }}>Tháng {i + 1}</button>
            );
          })}
        </div>
      ) : (
        <Days month={month}>
          {(day) => (
            <button type="button" key={day} data-day={day} aria-label={formatDay(day)}
              tabIndex={cursor === day ? 0 : -1} autoFocus={cursor === day}
              aria-current={day === today ? "date" : undefined} aria-pressed={day === value}
              onClick={() => choose(day)} onKeyDown={(event) => navigate(event, day)}>
              {Number(day.slice(-2))}
            </button>
          )}
        </Days>
      )}
      <button type="button" className="cal-today" onClick={() => choose(today)}>
        Hôm nay · {formatDay(today)}
      </button>
    </>
  );
}

export function MealCalendar({ month, onMonthChange, meals }: {
  month: string; onMonthChange: (month: string) => void; meals?: MonthlyMeals;
}) {
  const today = vietnamDate();
  return (
    <section className="cal cal-overview tab-panel card pickup-schedule" aria-label="Lịch cơm trong tháng">
      <div className="schedule-heading">
        <div>
          <span className="eyebrow">LỊCH CƠM TRONG THÁNG</span>
          <h2 aria-live="polite">{formatMonth(month)}</h2>
        </div>
        <div className="schedule-week-nav">
          <button type="button" aria-label="Tháng trước" onClick={() => onMonthChange(shiftMonth(month, -1))}>
            <ChevronLeft size={17} />
          </button>
          <button type="button" onClick={() => onMonthChange(monthStart(today))}>Tháng này</button>
          <button type="button" aria-label="Tháng sau" onClick={() => onMonthChange(shiftMonth(month, 1))}>
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="cal-key">
        <span>Ngày có đơn cơm</span>
        <span>Hôm nay</span>
        {!meals && <small role="status">Đang tải…</small>}
      </div>
      <MealDays key={month} month={month} meals={meals} today={today} />
    </section>
  );
}

type Anchor = { day: string; left: number; top: number; up: boolean; maxHeight: number };

function MealDays({ month, meals, today }: {
  month: string; meals?: MonthlyMeals; today: string;
}) {
  const id = useId();
  const area = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [open, setOpen] = useState(false);
  const info = anchor && meals?.[anchor.day];

  function hold() {
    if (timer.current) clearTimeout(timer.current);
  }
  function leave() {
    hold();
    timer.current = setTimeout(() => setOpen(false), 80);
  }
  useEffect(() => () => hold(), []);
  useEffect(() => {
    if (!open) return;
    function outside(event: Event) {
      if (!(event.target instanceof Element && area.current?.contains(event.target) &&
        event.target.closest(".cal-detail, .cal-cell[data-info]"))) setOpen(false);
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function dismiss() { setOpen(false); }
    window.addEventListener("resize", dismiss);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("resize", dismiss);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  function show(day: string, button: HTMLButtonElement) {
    hold();
    const { up, maxHeight } = roomAround(button, 300);
    setAnchor({
      day, up, maxHeight,
      left: button.offsetLeft + button.offsetWidth / 2,
      top: up ? button.offsetTop : button.offsetTop + button.offsetHeight,
    });
    setOpen(true);
  }

  return (
    <div className="cal-area" ref={area}>
      <Days month={month}>
        {(day) => {
          const meal = meals?.[day];
          const current = day === today ? "date" : undefined;
          const number = Number(day.slice(-2));
          const active = open && anchor?.day === day;
          return meal ? (
            <button type="button" className="cal-cell" key={day} data-info=""
              data-meal={meal.quantity > 0 || undefined} data-active={active || undefined}
              aria-label={formatDay(day)} aria-current={current} aria-describedby={active ? id : undefined}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") show(day, event.currentTarget);
              }}
              onPointerLeave={(event) => { if (event.pointerType === "mouse") leave(); }}
              onFocus={(event) => {
                if (event.currentTarget.matches(":focus-visible")) show(day, event.currentTarget);
              }}
              onBlur={leave}
              onClick={(event) => {
                if (active && !event.currentTarget.matches(":hover")) setOpen(false);
                else show(day, event.currentTarget);
              }}>
              {number}
            </button>
          ) : (
            <span key={day} className="cal-cell" aria-current={current}>{number}</span>
          );
        }}
      </Days>
      {anchor && info && (
        <div key={anchor.day} role="tooltip" id={id} aria-hidden={!open}
          className={`cal-detail${open ? " is-visible" : ""}${anchor.up ? " cal-above" : ""}`}
          style={{ left: `clamp(var(--half), ${anchor.left}px, 100% - var(--half))`, top: anchor.top, maxHeight: anchor.maxHeight }}
          onPointerEnter={({ currentTarget }) => {
            if (currentTarget.scrollHeight > currentTarget.clientHeight) hold();
          }}
          onPointerLeave={(event) => { if (event.pointerType === "mouse") leave(); }}>
          <div className="cal-detail-title">
            <strong>{formatDay(anchor.day)}</strong>
            <b><Utensils size={14} /> {info.quantity} suất</b>
          </div>
          <div className="cal-detail-group">
            <ShoppingBag size={16} /> Người đi mua
          </div>
          <div className="cal-people cal-buyers">
            {info.buyers.length ? info.buyers.map((name, i) => <span key={i}>{name}</span>) : "Chưa phân công"}
          </div>
          <div className="cal-detail-group">
            <Users size={16} /> Người ăn ({info.diners.length})
          </div>
          <div className="cal-people">
            {info.diners.length ? info.diners.map((name, i) => <span key={i}>{name}</span>) : "Chưa có đơn"}
          </div>
        </div>
      )}
    </div>
  );
}
