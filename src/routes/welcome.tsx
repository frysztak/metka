import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/welcome')({ component: WelcomePage })

/** First-run onboarding: welcome, connect a printer, choose the loaded roll. Placeholder. */
function WelcomePage() {
  return null
}
