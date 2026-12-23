import { ClientOnly } from "@tanstack/react-router"
import { useTheme } from "@/lib/theme"
import { m } from "@/paraglide/messages"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

// The label depends on the language, which the prerendered shell must not.
const Toaster = (props: ToasterProps) => (
  <ClientOnly>
    <LocalizedToaster {...props} />
  </ClientOnly>
)

const LocalizedToaster = ({ ...props }: ToasterProps) => {
  const theme = useTheme()

  return (
    <Sonner
      theme={theme}
      containerAriaLabel={m.notifications_label()}
      // Above the tab bar and, where there is one, the floating button of the page.
      className="toaster group [--toast-bottom:calc(4.75rem+env(safe-area-inset-bottom))] in-[body:has([data-floating-button])]:[--toast-bottom:calc(9.25rem+env(safe-area-inset-bottom))] md:[--toast-bottom:24px]"
      // Print progress must not hide behind a later toast.
      expand
      // Sonner's idea of mobile ends at 600 px, the tab bar at 768 px.
      offset={{ bottom: "var(--toast-bottom)" }}
      mobileOffset={{ bottom: "var(--toast-bottom)" }}
      icons={{
        success: (
          <CircleCheckIcon className="size-4" />
        ),
        info: (
          <InfoIcon className="size-4" />
        ),
        warning: (
          <TriangleAlertIcon className="size-4" />
        ),
        error: (
          <OctagonXIcon className="size-4" />
        ),
        loading: (
          <Loader2Icon className="size-4 animate-spin" />
        ),
      }}
      style={
        {
          fontFamily: "inherit",
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
          actionButton:
            "relative pointer-coarse:after:absolute pointer-coarse:after:-inset-x-2 pointer-coarse:after:-inset-y-2.5",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
