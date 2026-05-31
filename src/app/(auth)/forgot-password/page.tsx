'use client'

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { Mail, Loader2, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react'
import { forgotPasswordAction } from '@/modules/auth/actions'
import { forgotPasswordSchema, type ForgotPasswordInput } from '@/modules/auth/schemas'

export default function ForgotPasswordPage() {
  const [serverMessage, setServerMessage] = useState<{
    type: 'error' | 'success'
    text: string
  } | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
  })

  const onSubmit = async (data: ForgotPasswordInput) => {
    setServerMessage(null)
    const result = await forgotPasswordAction(data)
    setServerMessage({
      type: result.success ? 'success' : 'error',
      text: result.success ? result.message! : result.error,
    })
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="glass-card rounded-2xl p-8"
    >
      <Link
        href="/login"
        className="inline-flex items-center gap-2 text-zinc-400 text-sm mb-6 hover:text-zinc-200 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to sign in
      </Link>

      <div className="mb-8">
        <h1 className="text-2xl font-bold text-white">Reset password</h1>
        <p className="text-zinc-400 text-sm mt-1">
          Enter your email and we&apos;ll send a reset link
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        {serverMessage && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className={`flex items-center gap-3 rounded-xl px-4 py-3 border ${
              serverMessage.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/20'
                : 'bg-red-500/10 border-red-500/20'
            }`}
          >
            {serverMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            )}
            <p className={`text-sm ${serverMessage.type === 'success' ? 'text-emerald-400' : 'text-red-400'}`}>
              {serverMessage.text}
            </p>
          </motion.div>
        )}

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-zinc-300" htmlFor="email">
            Email address
          </label>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              id="email"
              type="email"
              placeholder="you@company.com"
              className="input-field pl-10"
              {...register('email')}
            />
          </div>
          {errors.email && (
            <p className="text-red-400 text-xs">{errors.email.message}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full gradient-brand text-white font-semibold rounded-xl py-3.5 active:scale-95 transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed disabled:scale-100"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Sending...
            </>
          ) : (
            'Send Reset Link'
          )}
        </button>
      </form>
    </motion.div>
  )
}
