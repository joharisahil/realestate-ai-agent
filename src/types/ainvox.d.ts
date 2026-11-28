export {}

declare global {
  interface Window {
    AinvoxDialer?: new () => {
      open: () => Promise<unknown>
      call: (phoneNumber: string, connect: boolean) => Promise<unknown>
    }
  }
}
