import { ShieldIcon } from "./Icons";

interface AuthHeaderProps {
  title: string;
  subtitle?: string;
}

// Заголовок карточек входа, регистрации и подтверждения
export default function AuthHeader({ title, subtitle }: AuthHeaderProps) {
  return (
    <header className="auth-head">
      <span className="brand-mark brand-mark-lg">
        <ShieldIcon />
      </span>
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </header>
  );
}
