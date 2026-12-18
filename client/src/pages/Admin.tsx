import { useCallback, useEffect, useState } from "react";

import { api, ApiError } from "../api";
import {
  SEVERITIES,
  SEVERITY,
  describeDetails,
  eventLabel,
  money,
} from "../format";
import type { RiskReason, Severity } from "../format";

interface Stats {
  total_users: string;
  frozen_accounts: string;
  pending_transfers: string;
  completed_today: string;
  blocked_today: string;
  events_today: string;
}

interface ReviewItem {
  id: number;
  user_id: number;
  email: string;
  recipient: string;
  amount: string;
  risk_score: number;
  reasons: RiskReason[];
  ip: string | null;
  created_at: string;
}

interface BlockedIp {
  ip: string;
  ttl: number;
}

interface FrozenAccount {
  id: number;
  email: string;
  balance: string;
}

interface SecurityEventRow {
  id: number;
  email: string | null;
  type: string;
  severity: Severity;
  ip: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

const REFRESH_MS = 10_000;

interface DashboardData {
  stats: Stats;
  queue: ReviewItem[];
  blockedIps: BlockedIp[];
  frozen: FrozenAccount[];
  events: SecurityEventRow[];
}

async function fetchDashboard(severity: Severity | ""): Promise<DashboardData> {
  const query = severity ? `?severity=${severity}&limit=50` : "?limit=50";
  const [stats, q, ips, fr, ev] = await Promise.all([
    api<Stats>("/admin/stats"),
    api<{ items: ReviewItem[] }>("/admin/transfers/review"),
    api<{ items: BlockedIp[] }>("/admin/blocked-ips"),
    api<{ items: FrozenAccount[] }>("/admin/frozen-accounts"),
    api<{ items: SecurityEventRow[] }>(`/admin/events${query}`),
  ]);
  return {
    stats,
    queue: q.items,
    blockedIps: ips.items,
    frozen: fr.items,
    events: ev.items,
  };
}

export default function Admin() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [queue, setQueue] = useState<ReviewItem[]>([]);
  const [blockedIps, setBlockedIps] = useState<BlockedIp[]>([]);
  const [frozen, setFrozen] = useState<FrozenAccount[]>([]);
  const [events, setEvents] = useState<SecurityEventRow[]>([]);
  const [severity, setSeverity] = useState<Severity | "">("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((d: DashboardData) => {
    setStats(d.stats);
    setQueue(d.queue);
    setBlockedIps(d.blockedIps);
    setFrozen(d.frozen);
    setEvents(d.events);
    setError(null);
  }, []);

  const showError = useCallback((err: unknown) => {
    setError(
      err instanceof ApiError ? err.message : "Не удалось загрузить данные",
    );
  }, []);

  const load = useCallback(
    () => fetchDashboard(severity).then(apply).catch(showError),
    [severity, apply, showError],
  );

  // Обновление каждые 10 секунд; интервал очищается при уходе со страницы
  useEffect(() => {
    let active = true;
    const tick = () => {
      fetchDashboard(severity)
        .then((d) => {
          if (active) apply(d);
        })
        .catch((err: unknown) => {
          if (active) showError(err);
        });
    };
    tick();
    const timer = setInterval(tick, REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [severity, apply, showError]);

  async function act(path: string) {
    setBusy(true);
    try {
      await api(path, { method: "POST" });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Сервер недоступен");
    } finally {
      setBusy(false);
    }
  }

  const tiles: [string, string | undefined, string][] = [
    ["Пользователи", stats?.total_users, ""],
    ["Выполнено сегодня", stats?.completed_today, "tone-success"],
    ["На проверке", stats?.pending_transfers, "tone-warning"],
    ["Заблокировано сегодня", stats?.blocked_today, "tone-danger"],
    ["Заморожено", stats?.frozen_accounts, "tone-danger"],
    ["Событий сегодня", stats?.events_today, ""],
  ];

  const filters: [Severity | "", string][] = [
    ["", "Все"],
    ...SEVERITIES.map((s): [Severity, string] => [s, SEVERITY[s].label]),
  ];

  return (
    <div className="page page-wide">
      <header className="page-head">
        <h1>Панель аналитика</h1>
        <p>Данные обновляются каждые 10 секунд</p>
      </header>

      {error && <p className="alert alert-error" role="alert">{error}</p>}

      <section className="stats">
        {tiles.map(([label, value, tone]) => (
          <div key={label} className={`stat ${tone}`}>
            <span className="stat-label">{label}</span>
            <strong className="stat-value">{value ?? "—"}</strong>
          </div>
        ))}
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">Операции на проверке</h2>
          {queue.length > 0 && <span className="count">{queue.length}</span>}
        </div>

        {queue.length === 0 ? (
          <p className="empty">Очередь пуста</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>№</th>
                  <th>Клиент</th>
                  <th className="num">Сумма, ₽</th>
                  <th className="num">Риск</th>
                  <th>Причины</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {queue.map((t) => (
                  <tr key={t.id}>
                    <td className="muted">{t.id}</td>
                    <td>
                      {t.email}
                      <div className="cell-sub mono">{t.ip ?? "—"}</div>
                    </td>
                    <td className="num">{money(t.amount)}</td>
                    <td className="num">{t.risk_score}</td>
                    <td className="cell-wrap">
                      {t.reasons.map((r) => r.description).join("; ")}
                    </td>
                    <td>
                      <div className="cell-actions">
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={busy}
                          onClick={() => void act(`/admin/transfers/${t.id}/approve`)}
                        >
                          Одобрить
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          disabled={busy}
                          onClick={() => void act(`/admin/transfers/${t.id}/reject`)}
                        >
                          Отклонить
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Заблокированные IP</h2>
            {blockedIps.length > 0 && <span className="count">{blockedIps.length}</span>}
          </div>

          {blockedIps.length === 0 ? (
            <p className="empty">Нет заблокированных адресов</p>
          ) : (
            <ul className="list">
              {blockedIps.map((b) => (
                <li key={b.ip} className="list-item">
                  <div>
                    <span className="mono">{b.ip}</span>
                    <div className="cell-sub">ещё {Math.ceil(b.ttl / 60)} мин</div>
                  </div>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() =>
                      void act(`/admin/blocked-ips/${encodeURIComponent(b.ip)}/unblock`)
                    }
                  >
                    Разблокировать
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Замороженные учётные записи</h2>
            {frozen.length > 0 && <span className="count">{frozen.length}</span>}
          </div>

          {frozen.length === 0 ? (
            <p className="empty">Нет замороженных учётных записей</p>
          ) : (
            <ul className="list">
              {frozen.map((a) => (
                <li key={a.id} className="list-item">
                  <div>
                    <span>{a.email}</span>
                    <div className="cell-sub">Баланс {money(a.balance)} ₽</div>
                  </div>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => void act(`/admin/accounts/${a.id}/unfreeze`)}
                  >
                    Разморозить
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">Журнал событий безопасности</h2>

          <div className="chips" role="group" aria-label="Фильтр по уровню">
            {filters.map(([value, label]) => (
              <button
                key={value || "all"}
                type="button"
                className={`chip${severity === value ? " is-active" : ""}`}
                aria-pressed={severity === value}
                onClick={() => setSeverity(value)}
              >
                {value && <span className={`dot dot-${SEVERITY[value].tone}`} />}
                {label}
              </button>
            ))}
          </div>
        </div>

        {events.length === 0 ? (
          <p className="empty">Событий нет</p>
        ) : (
          <div className="table-wrap">
            <table className="table table-events">
              <thead>
                <tr>
                  <th>Время</th>
                  <th>Событие</th>
                  <th>Уровень</th>
                  <th>Источник</th>
                  <th>Подробности</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => {
                  const details = describeDetails(ev.details);
                  const created = new Date(ev.created_at);
                  return (
                    <tr key={ev.id}>
                      <td className="nowrap">
                        {created.toLocaleTimeString("ru-RU")}
                        <div className="cell-sub">
                          {created.toLocaleDateString("ru-RU")}
                        </div>
                      </td>
                      <td>
                        {eventLabel(ev.type)}
                        <div className="cell-sub mono">{ev.type}</div>
                      </td>
                      <td>
                        <span className={`badge badge-${SEVERITY[ev.severity].tone}`}>
                          {SEVERITY[ev.severity].label}
                        </span>
                      </td>
                      <td>
                        {ev.email ?? <span className="muted">—</span>}
                        <div className="cell-sub mono">{ev.ip ?? "—"}</div>
                      </td>
                      <td>
                        {details.length === 0 ? (
                          <span className="muted">—</span>
                        ) : (
                          <dl className="kv">
                            {details.map((d) => (
                              <div key={d.key} className="kv-item">
                                <dt>{d.label}</dt>
                                <dd>{d.value}</dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
