'use client'

import { indiaPhoneInputValue } from '@/lib/phone'

type IndiaPhoneInputProps = {
  id?: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  placeholder?: string
  required?: boolean
  disabled?: boolean
  maxLength?: number
  ariaInvalid?: boolean
  inputClassName?: string
}

export function IndiaPhoneInput({
  id, value, onChange, onBlur, placeholder = '98765 43210', required, disabled, maxLength = 24,
  ariaInvalid, inputClassName = 'min-w-0 flex-1 bg-transparent px-3 py-2.5 text-slate-900 outline-none',
}: IndiaPhoneInputProps) {
  return <div className={`flex items-center overflow-hidden rounded-lg border ${ariaInvalid ? 'border-red-300' : 'border-slate-300'} bg-white focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100`}>
    <span aria-hidden="true" className="flex h-full shrink-0 items-center border-r border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700">+91</span>
    <input
      id={id}
      type="tel"
      value={indiaPhoneInputValue(value)}
      onChange={(event) => onChange(indiaPhoneInputValue(event.target.value))}
      onBlur={onBlur}
      placeholder={placeholder}
      required={required}
      disabled={disabled}
      maxLength={maxLength}
      aria-invalid={ariaInvalid}
      className={inputClassName}
    />
  </div>
}
