'use client'

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { motion } from 'framer-motion'
import {
  Eye, EyeOff, Loader2, Mail, Lock, User, Building2,
  Phone, AlertCircle, CheckCircle2
} from 'lucide-react'
import { signUpAction } from '@/modules/auth/actions'
import { signUpSchema, type SignUpInput } from '@/modules/auth/schemas'

const requirements = [
  { label: 'At least 8 characters', test: (p: string) => p.length >= 8 },
  { label: 'One uppercase letter', test: (p: string) => /[A-Z]/.test(p) },
  { label: 'One number', test: (p: string) => /[0-9]/.test(p) },
]

export default function SignUpPage() {
  const router = useRouter()
  const [showPassword, setShowPassword] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<SignUpInput>({
    resolver: zodResolver(signUpSchema),
  })

  const passwordValue = watch('password', '')

  const onSubmit = async (data: SignUpInput) => {
    setServerError(null)
    const result = await signUpAction(data)
    if (result.success) {
      setSuccess(true)
      setTimeout(() => router.push('/'), 1000)
    } else {
      setServerError(result.error)
    }
  }

  if (success) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="glass-card rounded-2xl p-8 text-center"
      >
        <div className="w-16 h-16 rounded-full bg-emerald-500/20 flex items-center justify-center mx-auto mb-4">
          <CheckCircle2 className="w-8 h-8 text-emerald-400" />
        </div>
        <h2 className="text-xl font-bold text-white mb-2">Account Created!</h2>
        <p className="text-zinc-400 text-sm">Redirecting to your dashboard...</p>
      </motion.div>
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      className="glass-card rounded-2xl p-8"
    >
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-white">Create your account</h1>
        <p className="text-zinc-400 text-sm mt-1">
          Set up EstateFlow CRM for your team
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {serverError && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="flex items-center gap-3 rounded-xl bg-red-500/10 border border-red-500/20 px-4 py-3"
          >
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <p className="text-red-400 text-sm">{serverError}</p>
          </motion.div>
        )}

        {/* Full Name */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-zinc-300" htmlFor="full_name">
            Full Name
          </label>
          <div className="relative">
            <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              id="full_name"
              type="text"
              placeholder="Raj Sharma"
              autoComplete="name"
              className="input-field pl-10"
              {...register('full_name')}
            />
          </div>
          {errors.full_name && (
            <p className="text-red-400 text-xs">{errors.full_name.message}</p>
          )}
        </div>

        {/* Company Name */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-zinc-300" htmlFor="organization_name">
            Company Name
          </label>
          <div className="relative">
            <Building2 className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              id="organization_name"
              type="text"
              placeholder="Sharma Realty Pvt Ltd"
              className="input-field pl-10"
              {...register('organization_name')}
            />
          </div>
          {errors.organization_name && (
            <p className="text-red-400 text-xs">{errors.organization_name.message}</p>
          )}
        </div>

        {/* Email */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-zinc-300" htmlFor="email">
            Work Email
          </label>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              id="email"
              type="email"
              placeholder="raj@sharmaRealty.com"
              autoComplete="email"
              className="input-field pl-10"
              {...register('email')}
            />
          </div>
          {errors.email && (
            <p className="text-red-400 text-xs">{errors.email.message}</p>
          )}
        </div>

        {/* Phone */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-zinc-300" htmlFor="phone">
            Phone{' '}
            <span className="text-zinc-600 font-normal">(optional)</span>
          </label>
          <div className="relative">
            <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              id="phone"
              type="tel"
              placeholder="+91 98765 43210"
              autoComplete="tel"
              className="input-field pl-10"
              {...register('phone')}
            />
          </div>
          {errors.phone && (
            <p className="text-red-400 text-xs">{errors.phone.message}</p>
          )}
        </div>

        {/* Password */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-zinc-300" htmlFor="password">
            Password
          </label>
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder="••••••••"
              autoComplete="new-password"
              className="input-field pl-10 pr-11"
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 transition-colors"
              tabIndex={-1}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {/* Password strength indicators */}
          {passwordValue && (
            <div className="space-y-1 pt-1">
              {requirements.map((req) => (
                <div key={req.label} className="flex items-center gap-2">
                  <div
                    className={`w-3.5 h-3.5 rounded-full flex items-center justify-center transition-colors ${
                      req.test(passwordValue) ? 'bg-emerald-500' : 'bg-zinc-700'
                    }`}
                  >
                    {req.test(passwordValue) && (
                      <CheckCircle2 className="w-2.5 h-2.5 text-white" />
                    )}
                  </div>
                  <span
                    className={`text-xs transition-colors ${
                      req.test(passwordValue) ? 'text-emerald-400' : 'text-zinc-500'
                    }`}
                  >
                    {req.label}
                  </span>
                </div>
              ))}
            </div>
          )}

          {errors.password && (
            <p className="text-red-400 text-xs">{errors.password.message}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full gradient-brand text-white font-semibold rounded-xl py-3.5 mt-2 active:scale-95 transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed disabled:scale-100"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Creating account...
            </>
          ) : (
            "Create Account — It's Free"
          )}
        </button>

        <p className="text-center text-xs text-zinc-600 mt-2">
          By creating an account, you agree to our Terms of Service.
        </p>
      </form>

      <p className="mt-6 text-center text-sm text-zinc-500">
        Already have an account?{' '}
        <Link href="/login" className="text-rose-400 font-medium hover:text-rose-300 transition-colors">
          Sign in
        </Link>
      </p>
    </motion.div>
  )
}
