export async function callWithAinvox(phoneNumber: string): Promise<void> {
  if (typeof window === 'undefined' || !window.AinvoxDialer) {
    console.error('Ainvox dialer is not available. Check that the Ainvox web client loaded successfully.')
    return
  }

  const ainvox = new window.AinvoxDialer()
  await ainvox.open()
  await ainvox.call(phoneNumber, true)
}
