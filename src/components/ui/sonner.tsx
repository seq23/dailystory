import React from "react"
import { uiText, useUiLanguage } from "@/i18n/uiText"
import { Toaster as Sonner, toast } from "sonner"

type ToasterProps = React.ComponentProps<typeof Sonner>

// The site has one (light) theme, so toasts are light too: "system" would turn them dark on a
// phone set to dark mode while the page around them stays light.
const Toaster = ({ ...props }: ToasterProps) => {
  useUiLanguage()
  return (
    <Sonner
      theme="light"
      containerAriaLabel={uiText("Notifications")}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  )
}

export { Toaster, toast }
