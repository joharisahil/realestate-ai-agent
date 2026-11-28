import type { Metadata, Viewport } from 'next'
import Script from 'next/script'
import { Inter } from 'next/font/google'
import './globals.css'

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
})

export const metadata: Metadata = {
  title: {
    default: 'EstateFlow CRM',
    template: '%s | EstateFlow CRM',
  },
  description:
    'AI-powered Real Estate Lead Response & Sales Automation Platform. Capture leads instantly, auto-assign agents, bridge calls, and close deals faster.',
  keywords: ['real estate CRM', 'lead management', 'sales automation', 'property CRM', 'EstateFlow'],
  authors: [{ name: 'EstateFlow' }],
  creator: 'EstateFlow',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'EstateFlow CRM',
  },
  formatDetection: {
    telephone: false,
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#f8fafc',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={inter.variable}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      </head>
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <Script src="https://app.ainvox.com/web-client/ainvox-dialer.js" strategy="afterInteractive" />
        {children}
      </body>
    </html>
  )
}
