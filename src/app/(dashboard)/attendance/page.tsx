'use client'

import { useState, useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { isManagerLike } from '@/lib/permissions'
import {
  Clock, MapPin, Camera, Upload, AlertCircle, CheckCircle2,
  UserCheck, LogOut, Calendar, RefreshCw, Eye, EyeOff
} from 'lucide-react'
import {
  getTodayAttendanceAction,
  checkInAction,
  checkOutAction,
  getAttendanceHistoryAction,
  getOrgAttendanceTodayAction
} from '@/modules/attendance/actions'
import type { Attendance } from '@/types'

export default function AttendancePage() {
  const [time, setTime] = useState<string>('')
  const [dateStr, setDateStr] = useState<string>('')
  const [loading, setLoading] = useState<boolean>(true)
  
  // Attendance records
  const [todayRecord, setTodayRecord] = useState<Attendance | null>(null)
  const [history, setHistory] = useState<Attendance[]>([])
  const [orgAttendance, setOrgAttendance] = useState<any[]>([])
  const [isAdminOrManager, setIsAdminOrManager] = useState<boolean>(false)
  const [activeTab, setActiveTab] = useState<'my-attendance' | 'team'>('my-attendance')

  // Geolocation state
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [locLoading, setLocLoading] = useState<boolean>(false)
  const [locError, setLocError] = useState<string | null>(null)

  // Camera & Image state
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null)
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null)
  const [camError, setCamError] = useState<string | null>(null)
  const [camLoading, setCamLoading] = useState<boolean>(false)
  const [useUploadFallback, setUseUploadFallback] = useState<boolean>(false)

  // UI inputs
  const [notes, setNotes] = useState<string>('')
  const [actionLoading, setActionLoading] = useState<boolean>(false)
  const [feedback, setFeedback] = useState<{ success: boolean; msg: string } | null>(null)

  // Refs for camera stream
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Update Clock
  useEffect(() => {
    const updateTime = () => {
      const d = new Date()
      setTime(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }))
      setDateStr(d.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }))
    }
    updateTime()
    const timer = setInterval(updateTime, 1000)
    return () => clearInterval(timer)
  }, [])

  // Initialize data
  useEffect(() => {
    async function loadData() {
      setLoading(true)
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        // Check profile role
        const { data: profile } = await supabase
          .from('profiles')
          .select('role, role_id')
          .eq('id', user.id)
          .single() as { data: { role: string; role_id: string | null } | null }

        const { data: assignedRole } = profile?.role_id
          ? await supabase.from('roles').select('role_key').eq('id', profile.role_id).maybeSingle() as { data: { role_key: string } | null }
          : { data: null }
        
        if (profile && isManagerLike(assignedRole?.role_key || profile.role)) {
          setIsAdminOrManager(true)
        }

        // Fetch Today's Record
        const todayRes = await getTodayAttendanceAction()
        if (todayRes.success) {
          setTodayRecord(todayRes.data || null)
        }

        // Fetch History
        const historyRes = await getAttendanceHistoryAction(10)
        if (historyRes.success) {
          setHistory(historyRes.data || [])
        }
      }
      setLoading(false)
    }

    loadData()
  }, [])

  // Fetch Team Presence if tab changes & user is authorized
  useEffect(() => {
    if (activeTab === 'team' && isAdminOrManager) {
      fetchTeamPresence()
    }
  }, [activeTab, isAdminOrManager])

  const fetchTeamPresence = async () => {
    const res = await getOrgAttendanceTodayAction()
    if (res.success) {
      setOrgAttendance(res.data || [])
    }
  }

  // Resolve Location
  const requestLocation = () => {
    setLocLoading(true)
    setLocError(null)

    if (!navigator.geolocation) {
      setLocError('Geolocation is not supported by your browser.')
      setLocLoading(false)
      return
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({
          lat: position.coords.latitude,
          lng: position.coords.longitude
        })
        setLocLoading(false)
      },
      (error) => {
        console.error('Geolocation error:', error)
        setLocError('Unable to retrieve location. Please enable location permissions.')
        setLocLoading(false)
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  // Start Camera Stream
  const startCamera = async () => {
    setCamLoading(true)
    setCamError(null)
    setCapturedBlob(null)
    setCapturedDataUrl(null)

    try {
      if (stream) {
        stream.getTracks().forEach(track => track.stop())
      }

      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      })

      setStream(mediaStream)
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream
        videoRef.current.play().catch(e => console.error('Play video error:', e))
      }
    } catch (e: any) {
      console.error('Camera access error:', e)
      setCamError('Unable to access webcam. Please use direct file upload fallback.')
      setUseUploadFallback(true)
    } finally {
      setCamLoading(false)
    }
  }

  // Stop Camera Stream
  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach(track => track.stop())
      setStream(null)
    }
  }

  // Capture Canvas Screenshot
  const captureSelfie = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current
      const canvas = canvasRef.current
      const ctx = canvas.getContext('2d')

      if (ctx) {
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        // Mirror the image for intuitive selfie feel
        ctx.translate(canvas.width, 0)
        ctx.scale(-1, 1)
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        ctx.setTransform(1, 0, 0, 1, 0, 0) // Reset transform

        const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
        setCapturedDataUrl(dataUrl)

        // Convert dataUrl to blob
        canvas.toBlob((blob) => {
          setCapturedBlob(blob)
        }, 'image/jpeg', 0.85)

        stopCamera()
      }
    }
  }

  // Handle file upload selection fallback
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      const reader = new FileReader()
      reader.onloadend = () => {
        setCapturedDataUrl(reader.result as string)
      }
      reader.readAsDataURL(file)
      setCapturedBlob(file)
    }
  }

  // Submit Check-In
  const handleCheckIn = async () => {
    if (!coords) {
      setFeedback({ success: false, msg: 'Please resolve your location first.' })
      return
    }

    if (!capturedBlob) {
      setFeedback({ success: false, msg: 'A selfie upload is required for check-in verification.' })
      return
    }

    setActionLoading(true)
    setFeedback(null)

    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not authenticated')

      // Get profile organization
      const { data: profile } = await supabase
        .from('profiles')
        .select('organization_id')
        .eq('id', user.id)
        .single() as { data: { organization_id: string } | null }
      
      if (!profile) throw new Error('Profile details missing')

      // 1. Upload Selfie to Storage Bucket 'attendance-selfies'
      const orgId = profile.organization_id
      const filename = `selfie_${Date.now()}.jpg`
      const filePath = `${orgId}/${user.id}/${filename}`

      const { error: uploadErr } = await supabase.storage
        .from('attendance-selfies')
        .upload(filePath, capturedBlob, {
          contentType: 'image/jpeg',
          upsert: true
        })

      if (uploadErr) {
        console.error('Selfie upload failed:', uploadErr)
        throw new Error(`Selfie upload failed: ${uploadErr.message}`)
      }

      // 2. Fetch Public URL
      const { data: { publicUrl } } = supabase.storage
        .from('attendance-selfies')
        .getPublicUrl(filePath)

      // 3. Trigger Server Action Check In
      const checkInRes = await checkInAction({
        lat: coords.lat,
        lng: coords.lng,
        selfieUrl: publicUrl,
        notes: notes || undefined
      })

      if (checkInRes.success && checkInRes.data) {
        setTodayRecord(checkInRes.data)
        setHistory(prev => [checkInRes.data!, ...prev])
        setFeedback({ success: true, msg: 'Checked in successfully!' })
        setNotes('')
        setCapturedBlob(null)
        setCapturedDataUrl(null)
      } else if (!checkInRes.success) {
        setFeedback({ success: false, msg: checkInRes.error })
      }
    } catch (e: any) {
      console.error(e)
      setFeedback({ success: false, msg: e.message || 'Check-in failed.' })
    } finally {
      setActionLoading(false)
    }
  }

  // Submit Check-Out
  const handleCheckOut = async () => {
    setActionLoading(true)
    setFeedback(null)

    // Grab coords again on checkout
    let checkoutLat: number | null = null
    let checkoutLng: number | null = null

    try {
      const getPosition = () => new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true })
      })
      const pos = await getPosition()
      checkoutLat = pos.coords.latitude
      checkoutLng = pos.coords.longitude
    } catch (e) {
      console.warn('Geolocation failed on checkout, using default', e)
    }

    try {
      const checkOutRes = await checkOutAction({
        lat: checkoutLat,
        lng: checkoutLng,
        notes: notes || undefined
      })

      if (checkOutRes.success && checkOutRes.data) {
        setTodayRecord(checkOutRes.data)
        // Refresh history
        const historyRes = await getAttendanceHistoryAction(10)
        if (historyRes.success) {
          setHistory(historyRes.data || [])
        }
        setFeedback({ success: true, msg: 'Checked out successfully! Have a great evening.' })
        setNotes('')
      } else if (!checkOutRes.success) {
        setFeedback({ success: false, msg: checkOutRes.error })
      }
    } catch (e: any) {
      console.error(e)
      setFeedback({ success: false, msg: e.message || 'Check-out failed.' })
    } finally {
      setActionLoading(false)
    }
  }

  // UI state variables
  const isCheckedIn = !!todayRecord
  const isCheckedOut = !!todayRecord?.check_out_at

  return (
    <div className="animate-fade-in-up space-y-6">
      
      {/* ── Header / Greeting ──────────────────────────────────── */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Attendance Panel</h1>
          <p className="text-slate-500 text-sm mt-0.5">GPS and Selfie Attendance verification</p>
        </div>

        {/* Live digital clock */}
        <div className="glass-card rounded-2xl px-5 py-3 flex items-center gap-4 border border-zinc-800/80 w-full md:w-auto shrink-0 shadow-lg">
          <div className="w-10 h-10 rounded-xl bg-zinc-850 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5 text-rose-400 animate-pulse" />
          </div>
          <div>
            <p className="text-rose-400 font-bold text-lg tracking-wider font-mono">{time || '00:00:00'}</p>
            <p className="text-slate-500 text-[10px] uppercase font-semibold">{dateStr || 'Loading Date...'}</p>
          </div>
        </div>
      </div>

      {/* ── Tabs for Admins/Managers ───────────────────────────── */}
      {isAdminOrManager && (
        <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 max-w-sm">
          <button
            onClick={() => setActiveTab('my-attendance')}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
              activeTab === 'my-attendance'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            My Attendance
          </button>
          <button
            onClick={() => setActiveTab('team')}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
              activeTab === 'team'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Team Presence Today
          </button>
        </div>
      )}

      {loading ? (
        <div className="glass-card rounded-2xl p-10 flex flex-col items-center justify-center gap-3">
          <RefreshCw className="w-8 h-8 text-zinc-650 animate-spin" />
          <p className="text-slate-500 text-sm">Synchronizing attendance record...</p>
        </div>
      ) : activeTab === 'team' && isAdminOrManager ? (
        /* ── Team Presence Section ───────────────────────────── */
        <div className="glass-card rounded-2xl p-5 space-y-4">
          <div className="flex justify-between items-center">
            <h2 className="text-base font-semibold text-slate-900">Active Logs Today</h2>
            <button
              onClick={fetchTeamPresence}
              className="text-xs text-rose-400 flex items-center gap-1 hover:text-rose-300"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          {orgAttendance.length === 0 ? (
            <div className="py-8 text-center text-slate-500 text-sm">
              No team check-ins recorded for today yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {orgAttendance.map((rec) => (
                <div
                  key={rec.id}
                  className="bg-zinc-900/40 border border-zinc-800/80 rounded-2xl p-4 flex gap-4 hover:border-zinc-700/60 transition-colors"
                >
                  <div className="w-16 h-16 rounded-xl border border-zinc-800 overflow-hidden shrink-0 bg-zinc-950 flex items-center justify-center relative">
                    {rec.selfie_url ? (
                      <img
                        src={rec.selfie_url}
                        alt="Selfie"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Camera className="w-6 h-6 text-zinc-650" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {rec.profiles?.full_name ?? 'Team Member'}
                    </p>
                    
                    <div className="flex items-center gap-3 text-xs text-slate-500">
                      <span>IN: <strong className="text-slate-700">{new Date(rec.check_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong></span>
                      {rec.check_out_at && (
                        <span>OUT: <strong className="text-slate-700">{new Date(rec.check_out_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong></span>
                      )}
                    </div>

                    <p className="text-xs text-slate-500 truncate flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-rose-500 shrink-0" />
                      {rec.check_in_lat ? `${Number(rec.check_in_lat).toFixed(4)}, ${Number(rec.check_in_lng).toFixed(4)}` : 'GPS missing'}
                    </p>

                    {rec.notes && (
                      <p className="text-[11px] text-slate-500 italic mt-1 bg-zinc-950/40 px-2 py-1 rounded border border-zinc-850 truncate">
                        &quot;{rec.notes}&quot;
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* ── My Attendance Section ───────────────────────────── */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          <div className="lg:col-span-2 space-y-6">
            
            {/* Feedback Alert */}
            {feedback && (
              <div
                className={`rounded-2xl p-4 flex gap-3 border ${
                  feedback.success
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                    : 'bg-red-500/10 border-red-500/30 text-red-400'
                }`}
              >
                {feedback.success ? (
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                ) : (
                  <AlertCircle className="w-5 h-5 shrink-0" />
                )}
                <p className="text-sm font-medium">{feedback.msg}</p>
              </div>
            )}

            {/* Attendance Status Dashboard */}
            {isCheckedOut ? (
              /* State 3: Fully Checked Out */
              <div className="glass-card rounded-2xl p-6 border-zinc-800 bg-zinc-900/40 text-center space-y-6">
                <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-500/20 shadow-glow-emerald">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-900">Duties Complete for Today!</h2>
                  <p className="text-slate-500 text-sm mt-1">You have successfully checked out. Great job today!</p>
                </div>

                <div className="grid grid-cols-2 gap-3 max-w-md mx-auto bg-zinc-950/60 p-4 rounded-2xl border border-zinc-800/80">
                  <div>
                    <span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">Checked In At</span>
                    <p className="text-slate-700 font-semibold text-sm mt-0.5">
                      {new Date(todayRecord.check_in_at!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">Checked Out At</span>
                    <p className="text-slate-700 font-semibold text-sm mt-0.5">
                      {new Date(todayRecord.check_out_at!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                </div>
              </div>
            ) : isCheckedIn ? (
              /* State 2: Checked In (Awaiting Checkout) */
              <div className="glass-card rounded-2xl p-6 space-y-6 border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-emerald-500/5 border border-emerald-500/20 rounded-2xl p-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/20">
                      <UserCheck className="w-5 h-5 animate-pulse" />
                    </div>
                    <div>
                      <p className="text-emerald-400 font-semibold text-sm">Checked In & Active</p>
                      <p className="text-slate-500 text-xs mt-0.5">
                        In: {new Date(todayRecord.check_in_at!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-slate-500 font-medium">GPS Location:</span>
                    <span className="text-xs font-mono text-slate-700 bg-zinc-950 px-2 py-1 rounded border border-zinc-800">
                      {Number(todayRecord.check_in_lat).toFixed(4)}, {Number(todayRecord.check_in_lng).toFixed(4)}
                    </span>
                  </div>
                </div>

                {/* Checkout form area */}
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold text-slate-700">Ready to wrap up?</h3>
                  
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Checkout Comments (Optional)</label>
                    <textarea
                      placeholder="Add comments on today's activities, follow-ups, or notes..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      rows={3}
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none focus:ring-1 focus:ring-rose-500 transition-colors"
                    />
                  </div>

                  <button
                    onClick={handleCheckOut}
                    disabled={actionLoading}
                    className="w-full py-4 rounded-xl font-bold text-sm bg-gradient-to-r from-red-600 to-orange-600 hover:from-red-500 hover:to-orange-500 text-white shadow-lg shadow-red-650/20 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:pointer-events-none"
                  >
                    {actionLoading ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <LogOut className="w-4 h-4" />
                    )}
                    Check Out Now
                  </button>
                </div>
              </div>
            ) : (
              /* State 1: Awaiting Check-In */
              <div className="glass-card rounded-2xl p-6 space-y-6 border-zinc-800 bg-zinc-900/40">
                <h2 className="text-base font-semibold text-slate-900">Daily Duties Verification</h2>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  
                  {/* Geolocation Section */}
                  <div className="space-y-3">
                    <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">1. Geolocation Verification</span>
                    
                    {coords ? (
                      <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/20">
                          <MapPin className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-emerald-400 font-semibold text-xs">GPS Location Verified</p>
                          <p className="text-slate-500 font-mono text-[10px] mt-0.5 truncate">
                            Lat: {coords.lat.toFixed(6)} | Lng: {coords.lng.toFixed(6)}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 rounded-2xl bg-white border border-slate-200 flex flex-col gap-3">
                        <p className="text-slate-500 text-xs">GPS coordinates are required to verify check-in location.</p>
                        
                        <button
                          onClick={requestLocation}
                          disabled={locLoading}
                          className="py-2.5 px-4 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors flex items-center justify-center gap-2"
                        >
                          {locLoading ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <MapPin className="w-3.5 h-3.5 text-zinc-450" />
                          )}
                          {locError ? 'Retry Resolving GPS' : 'Resolve GPS Location'}
                        </button>

                        {locError && (
                          <p className="text-red-400 text-[11px] font-medium leading-normal">{locError}</p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Camera / Selfie Capture Section */}
                  <div className="space-y-3">
                    <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">2. Identity Verification (Selfie)</span>
                    
                    {capturedDataUrl ? (
                      <div className="relative rounded-2xl border border-slate-200 overflow-hidden bg-slate-900 aspect-video flex items-center justify-center">
                        <img src={capturedDataUrl} alt="Captured Selfie" className="w-full h-full object-cover" />
                        <button
                          onClick={() => {
                            setCapturedDataUrl(null)
                            setCapturedBlob(null)
                            if (!useUploadFallback) startCamera()
                          }}
                          className="absolute bottom-2 right-2 px-2.5 py-1.5 rounded-lg bg-white/95 border border-slate-200 backdrop-blur-md text-[10px] font-semibold text-slate-700 hover:text-slate-900"
                        >
                          Retake Selfie
                        </button>
                      </div>
                    ) : useUploadFallback ? (
                      /* File upload fallback */
                      <div className="p-4 rounded-2xl bg-white border border-slate-200 flex flex-col justify-center items-center gap-3 text-center min-h-[140px]">
                        <Upload className="w-6 h-6 text-zinc-650" />
                        <div className="space-y-1">
                          <p className="text-slate-500 text-xs">Webcam stream unavailable.</p>
                          <p className="text-zinc-650 text-[10px]">Tapping below will open your mobile front camera.</p>
                        </div>

                        <button
                          onClick={() => fileInputRef.current?.click()}
                          className="py-2 px-3 bg-white border border-slate-300 text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50"
                        >
                          Snap or Choose Photo
                        </button>

                        <input
                          type="file"
                          ref={fileInputRef}
                          accept="image/*"
                          capture="user"
                          onChange={handleFileChange}
                          className="hidden"
                        />
                      </div>
                    ) : (
                      /* Webcam Live Video container */
                      <div className="relative rounded-2xl border border-slate-200 overflow-hidden bg-slate-900 aspect-video flex flex-col items-center justify-center">
                        {stream ? (
                          <>
                            <video
                              ref={videoRef}
                              autoPlay
                              playsInline
                              muted
                              className="w-full h-full object-cover scale-x-[-1]"
                            />
                            <button
                              onClick={captureSelfie}
                              className="absolute bottom-3 px-3 py-2 rounded-xl gradient-brand text-white font-bold text-xs shadow hover:scale-105 active:scale-95 transition-all"
                            >
                              Snap Selfie
                            </button>
                          </>
                        ) : (
                          <div className="flex flex-col items-center gap-3 text-center p-4">
                            <Camera className="w-6 h-6 text-slate-300" />
                            <p className="text-slate-200 text-xs">Verify your identity using your front camera.</p>
                            <button
                              onClick={startCamera}
                              disabled={camLoading}
                              className="py-1.5 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold text-xs flex items-center gap-1.5"
                            >
                              {camLoading ? (
                                <RefreshCw className="w-3 h-3 animate-spin" />
                              ) : (
                                <Camera className="w-3.5 h-3.5" />
                              )}
                              Enable Selfie Stream
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                </div>

                {/* Additional inputs & final Check in button */}
                <div className="space-y-4 border-t border-zinc-850/60 pt-5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Check-in Notes (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. Starting site visit, entering office, working remotely..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="input-field"
                    />
                  </div>

                  <button
                    onClick={handleCheckIn}
                    disabled={actionLoading || !coords || !capturedBlob}
                    className="w-full py-4 rounded-xl font-bold text-sm gradient-brand text-white shadow-lg shadow-rose-500/20 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:pointer-events-none"
                  >
                    {actionLoading ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <UserCheck className="w-4 h-4" />
                    )}
                    Confirm Check In
                  </button>
                </div>
              </div>
            )}

          </div>

          {/* ── Sidebar: History Logs ───────────────────────────── */}
          <div className="space-y-6">
            
            {/* Quick stats mini card */}
            <div className="glass-card rounded-2xl p-5 border border-zinc-800 bg-zinc-900/40 space-y-4">
              <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Month Summary</span>
              
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-zinc-950/40 p-3 rounded-xl border border-zinc-850 text-center">
                  <p className="text-xs text-slate-500">Total Shifts</p>
                  <p className="text-xl font-bold text-slate-900 mt-1">{history.length}</p>
                </div>
                
                <div className="bg-zinc-950/40 p-3 rounded-xl border border-zinc-850 text-center">
                  <p className="text-xs text-slate-500">On Time</p>
                  <p className="text-xl font-bold text-emerald-450 mt-1">
                    {history.filter(h => h.check_in_at && new Date(h.check_in_at).getHours() < 10).length}
                  </p>
                </div>
              </div>
            </div>

            {/* Attendance History Panel */}
            <div className="glass-card rounded-2xl p-5 border border-zinc-800 bg-zinc-900/40 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-zinc-450" />
                History Log (Last 30 Days)
              </h2>

              {history.length === 0 ? (
                <div className="py-8 text-center text-slate-500 text-xs">
                  No attendance records found.
                </div>
              ) : (
                <div className="space-y-3 max-h-[350px] overflow-y-auto pr-1">
                  {history.map((rec) => {
                    const checkInDate = new Date(rec.check_in_at!)
                    const checkOutDate = rec.check_out_at ? new Date(rec.check_out_at) : null

                    return (
                      <div
                        key={rec.id}
                        className="bg-zinc-950/30 border border-zinc-850 hover:border-zinc-800 transition-colors p-3 rounded-xl flex justify-between items-center gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="text-zinc-250 font-semibold truncate">
                            {checkInDate.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                          </p>
                          <div className="flex gap-2 text-slate-500 text-[10px] mt-0.5">
                            <span>IN: {checkInDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                            {checkOutDate && (
                              <span>OUT: {checkOutDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                            )}
                          </div>
                        </div>

                        <span
                          className={`status-badge shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            rec.check_out_at
                              ? 'bg-zinc-800/20 text-slate-500 border-zinc-800/40'
                              : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 animate-pulse'
                          }`}
                        >
                          {rec.check_out_at ? 'Done' : 'Active'}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

          </div>

        </div>
      )}

      {/* Offscreen utility canvas for webcam snapping */}
      <canvas ref={canvasRef} className="hidden" />

    </div>
  )
}
