import { useState } from "react";
import type { InputHTMLAttributes } from "react";

import { EyeIcon, EyeOffIcon } from "./Icons";

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

// Поле пароля с кнопкой «показать / скрыть»
export default function PasswordInput(props: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="input-group">
      <input {...props} className="input" type={visible ? "text" : "password"} />

      <button
        type="button"
        className="input-addon"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
        aria-pressed={visible}
        title={visible ? "Скрыть пароль" : "Показать пароль"}
      >
        {visible ? <EyeOffIcon /> : <EyeIcon />}
      </button>
    </div>
  );
}
