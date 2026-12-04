"use client"

import { useEffect } from "react"

/**
 * iPhone: the on-screen keyboard does not shrink the layout (100% / 100dvh stay the full screen);
 * Safari pushes the page up instead, so headers and the newest messages leave the screen and the
 * composer floats above an empty gap. While `active`, this publishes the VISIBLE area on <html>:
 *   --kb-vh  visible height, --kb-vt  its offset from the top, [data-kb] while the keyboard is open.
 * Screens opt in with CSS (see the chat room in app-chats.css).
 *
 * iOS also scrolls the page under the keyboard (even with overflow hidden), so a room placed at
 * --kb-vt can land above the visible area: header under the status bar, an empty band between
 * the message field and the keys. After each change the room's real position is measured and the
 * difference goes into --kb-shift, so it always sits exactly in the visible area.
 */
export function useKeyboardViewport(active: boolean): void {
  useEffect(() => {
    if (!active) return
    const vv = window.visualViewport
    if (!vv) return
    const root = document.documentElement
    let fullHeight = vv.height
    let shift = 0
    let frame = 0
    const correct = () => {
      frame = 0
      const room = document.querySelector<HTMLElement>(".ttm-chat-immersive")
      if (!room || !root.hasAttribute("data-kb")) return
      const diff = vv.offsetTop - room.getBoundingClientRect().top
      if (Math.abs(diff) < 1) return
      shift += diff
      root.style.setProperty("--kb-shift", `${shift}px`)
    }
    const fit = () => {
      fullHeight = Math.max(fullHeight, vv.height)
      const open = vv.height < fullHeight * 0.75
      root.toggleAttribute("data-kb", open)
      root.style.setProperty("--kb-vh", `${vv.height}px`)
      root.style.setProperty("--kb-vt", `${vv.offsetTop}px`)
      if (!open && shift !== 0) {
        shift = 0
        root.style.removeProperty("--kb-shift")
      }
      if (open) {
        if (!frame) frame = requestAnimationFrame(correct)
        window.dispatchEvent(new Event("ttm-keyboard-open"))
      }
    }
    fit()
    vv.addEventListener("resize", fit)
    vv.addEventListener("scroll", fit)
    window.addEventListener("scroll", fit, { passive: true })
    return () => {
      vv.removeEventListener("resize", fit)
      vv.removeEventListener("scroll", fit)
      window.removeEventListener("scroll", fit)
      if (frame) cancelAnimationFrame(frame)
      root.removeAttribute("data-kb")
      root.style.removeProperty("--kb-vh")
      root.style.removeProperty("--kb-vt")
      root.style.removeProperty("--kb-shift")
    }
  }, [active])
}
