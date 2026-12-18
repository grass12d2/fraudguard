import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";

import { api, ApiError } from "../api";
import { useAuth } from "../context/auth-context";
import { STATUS, maskCard, money } from "../format";
import type { RiskReason, TransferStatus } from "../format";

interface Risk {
  score: number;
  reasons: RiskReason[];
}

interface TransferResult {
  id: number;
  status: TransferStatus;
  risk: Risk;
  next?: "confirm_totp" | "wait_for_analyst";
}

interface TransferRow {
  id: number;
  recipient: string;
  amount: string;
  status: TransferStatus;
  risk_score: number;
  reasons: RiskReason[];
  created_at: string;
}

function isTransferResult(body: unknown): body is TransferResult {
  return (
    typeof body === "object" &&
    body !== null &&
    "status" in body &&
    "risk" in body
  );
}

async function fetchHistory(): Promise<TransferRow[]> {
  const res = await api<{ items: TransferRow[] }>("/transfers?limit=20");
  return res.items;
}

// Цвет индикатора риска: зелёный / жёлтый / красный
const riskTone = (score: number) =>
  score >= 70 ? "danger" : score >= 40 ? "warning" : "success";

function StatusBadge({ status }: { status: TransferStatus }) {
  const s = STATUS[status] ?? { label: status, tone: "neutral" };
  return <span className={`badge badge-${s.tone}`}>{s.label}</span>;
}

export default function Transfers() {
  const { user, refresh } = useAuth();

  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [code, setCode] = useState("");
  const [result, setResult] = useState<TransferResult | null>(null);
  const [history, setHistory] = useState<TransferRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const showLoadError = useCallback((err: unknown) => {
    setError(
      err instanceof ApiError ? err.message : "Не удалось загрузить историю",
    );
  }, []);

  const loadHistory = useCallback(
    () => fetchHistory().then(setHistory).catch(showLoadError),
    [showLoadError],
  );

  useEffect(() => {
    let active = true;
    fetchHistory()
      .then((items) => {
        if (active) setHistory(items);
      })
      .catch((err: unknown) => {
        if (active) showLoadError(err);
      });
    return () => {
      active = false;
    };
  }, [showLoadError]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setResult(null);
    setLoading(true);

    try {
      const res = await api<TransferResult>("/transfers", {
        body: { recipient, amount: Number(amount) },
      });
      setResult(res);
      if (res.status === "completed") {
        setRecipient("");
        setAmount("");
      }
    } catch (err) {
      // Заблокированная операция приходит с кодом 403 и телом с оценкой риска
      if (err instanceof ApiError && isTransferResult(err.body)) {
        setResult(err.body);
      } else {
        setError(err instanceof ApiError ? err.message : "Сервер недоступен");
      }
    } finally {
      setLoading(false);
      await Promise.all([refresh(), loadHistory()]);
    }
  }

  async function onConfirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!result) return;

    setError(null);
    setLoading(true);

    try {
      await api(`/transfers/${result.id}/confirm`, { body: { code } });
      setMessage(`Операция №${result.id} подтверждена и выполнена`);
      setResult(null);
      setCode("");
      await Promise.all([refresh(), loadHistory()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Сервер недоступен");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Переводы</h1>
        <p>Каждая операция проходит проверку антифрод-системы</p>
      </header>

      <div className="grid-transfer">
        <section className="card balance">
          <span className="balance-label">Доступный баланс</span>
          <strong className="balance-value">
            {user ? `${money(user.balance)} ₽` : "—"}
          </strong>
          {user?.status === "frozen" && (
            <span className="badge badge-danger">Учётная запись заморожена</span>
          )}
        </section>

        <section className="card">
          <h2 className="card-title">Новый перевод</h2>

          <form className="form form-row" onSubmit={onSubmit}>
            <div className="field">
              <label className="field-label" htmlFor="recipient">
                Номер карты получателя
              </label>
              <input
                id="recipient"
                className="input"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                placeholder="4276 0000 1111 2222"
                inputMode="numeric"
                maxLength={255}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="amount">
                Сумма, ₽
              </label>
              <input
                id="amount"
                className="input"
                type="number"
                min="1"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="5 000"
                required
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? "Отправка..." : "Перевести"}
            </button>
          </form>

          {error && <p className="alert alert-error" role="alert">{error}</p>}
          {message && <p className="alert alert-success" role="status">{message}</p>}
        </section>
      </div>

      {result && (
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Операция №{result.id}</h2>
            <StatusBadge status={result.status} />
          </div>

          <div className="risk">
            <div className="risk-head">
              <span>Оценка риска</span>
              <strong>{result.risk.score} / 100</strong>
            </div>
            <div className="meter">
              <span
                className={`meter-fill meter-${riskTone(result.risk.score)}`}
                style={{ width: `${Math.min(result.risk.score, 100)}%` }}
              />
            </div>
          </div>

          {result.risk.reasons.length > 0 && (
            <ul className="reasons">
              {result.risk.reasons.map((r) => (
                <li key={r.rule}>
                  <span>{r.description}</span>
                  <span className="reasons-points">+{r.points}</span>
                </li>
              ))}
            </ul>
          )}

          {result.next === "confirm_totp" && (
            <form className="form form-inline" onSubmit={onConfirm}>
              <input
                className="input input-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                aria-label="Код из приложения-аутентификатора"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
              />
              <button type="submit" className="btn btn-primary" disabled={loading}>
                Подтвердить
              </button>
            </form>
          )}

          {result.next === "wait_for_analyst" && (
            <p className="alert alert-info">
              Операция передана аналитику. Включите 2FA, чтобы подтверждать
              такие операции самостоятельно.
            </p>
          )}

          {result.status === "blocked" && (
            <p className="alert alert-error">
              Операция заблокирована антифрод-системой.
            </p>
          )}
        </section>
      )}

      <section className="card">
        <h2 className="card-title">История</h2>

        {history.length === 0 ? (
          <p className="empty">Переводов пока нет</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>№</th>
                  <th>Получатель</th>
                  <th className="num">Сумма, ₽</th>
                  <th className="num">Риск</th>
                  <th>Статус</th>
                  <th>Дата</th>
                </tr>
              </thead>
              <tbody>
                {history.map((t) => (
                  <tr key={t.id}>
                    <td className="muted">{t.id}</td>
                    <td className="mono">{maskCard(t.recipient)}</td>
                    <td className="num">{money(t.amount)}</td>
                    <td className="num">{t.risk_score}</td>
                    <td>
                      <StatusBadge status={t.status} />
                    </td>
                    <td className="muted nowrap">
                      {new Date(t.created_at).toLocaleString("ru-RU")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
