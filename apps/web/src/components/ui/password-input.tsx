"use client";

import { forwardRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input, type InputProps } from "./input";

export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputProps, "type" | "endAdornment">>(
  (props, ref) => {
    const [visible, setVisible] = useState(false);
    const Icon = visible ? EyeOff : Eye;
    return (
      <Input
        ref={ref}
        {...props}
        type={visible ? "text" : "password"}
        endAdornment={
          <button
            type="button"
            tabIndex={0}
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "Hide password" : "Show password"}
            aria-pressed={visible}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-neutral-500 transition-colors duration-150 outline-none hover:text-neutral-950 focus-visible:text-neutral-950 focus-visible:outline-2 focus-visible:outline-neutral-950"
          >
            <Icon size={16} strokeWidth={1.75} aria-hidden />
          </button>
        }
      />
    );
  },
);

PasswordInput.displayName = "PasswordInput";
