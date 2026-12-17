"use client";

import { type InputHTMLAttributes, type ReactNode, forwardRef } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  endAdornment?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, endAdornment, className = "", id, ...props }, ref) => {
    const inputId = id ?? label?.toLowerCase().replace(/\s+/g, "-");
    const messageId = inputId ? `${inputId}-message` : undefined;
    const message = error ?? hint;
    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={inputId} className="text-sm font-medium text-neutral-950">
            {label}
          </label>
        )}
        <div className="relative">
          <input
            ref={ref}
            id={inputId}
            aria-invalid={error ? true : undefined}
            aria-describedby={message ? messageId : undefined}
            className={`h-11 w-full rounded-lg border bg-white px-3 text-sm text-neutral-950 outline-none
              placeholder:text-neutral-400 transition-colors duration-150 focus:ring-0
              disabled:cursor-not-allowed disabled:opacity-50
              ${error ? "border-danger focus:border-danger" : "border-neutral-200 focus:border-neutral-950"}
              ${endAdornment ? "pr-11" : ""}
              ${className}`}
            {...props}
          />
          {endAdornment && (
            <div className="absolute inset-y-0 right-0 flex items-center pr-1.5">{endAdornment}</div>
          )}
        </div>
        {message && (
          <p id={messageId} className={`text-xs ${error ? "text-danger" : "text-neutral-500"}`}>
            {message}
          </p>
        )}
      </div>
    );
  },
);

Input.displayName = "Input";
