import { useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";

import { api, ApiError } from "../api";
import AuthHeader from "../components/AuthHeader";
import PasswordInput from "../components/PasswordInput";
import { CheckIcon, DotIcon } from "../components/Icons";

const rules: [RegExp, string][] = [
  [/.{10,}/, "Не менее 10 символов"],
  [/[a-z]/, "Строчная буква"],
  [/[A-Z]/, "Заглавная буква"],
  [/\d/, "Цифра"],
  [/[^A-Za-z0-9]/, "Спецсимвол"],
];

export default function Register() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const checks = rules.map(([re, text]) => ({ text, ok: re.test(password) }));
  const allOk = checks.every((c) => c.ok);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    setMessage(null);
    setError(null);
    setLoading(true);

    try {
      const res = await api<{ message: string }>("/auth/register", {
        body: { email, password },
      });

      setMessage(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Сервер недоступен");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <AuthHeader
          title="Регистрация"
          subtitle="Создайте учётную запись FraudGuard"
        />

        <form className="form" onSubmit={onSubmit}>
          <div className="field">
            <label className="field-label" htmlFor="email">
              Электронная почта
            </label>
            <input
              id="email"
              className="input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="name@example.com"
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="password">
              Пароль
            </label>
            <PasswordInput
              id="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              placeholder="Придумайте пароль"
              maxLength={128}
              aria-describedby="password-rules"
              required
            />

            <ul className="checklist" id="password-rules">
              {checks.map((c) => (
                <li key={c.text} className={c.ok ? "is-ok" : undefined}>
                  {c.ok ? <CheckIcon /> : <DotIcon />}
                  {c.text}
                </li>
              ))}
            </ul>
          </div>

          {message && <p className="alert alert-success" role="status">{message}</p>}
          {error && <p className="alert alert-error" role="alert">{error}</p>}

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={!allOk || loading || !email.trim()}
          >
            {loading ? "Отправка..." : "Зарегистрироваться"}
          </button>
        </form>

        <p className="auth-footer">
          Уже есть аккаунт? <Link to="/login">Войти</Link>
        </p>
      </section>
    </main>
  );
}
