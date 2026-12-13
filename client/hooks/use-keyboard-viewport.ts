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
 *
 * iOS 26 (installed app): with the keyboard up the visible area is panned down the screen
 * (visualViewport.offsetTop > 0) while fixed elements are drawn against the visible area itself,
 * so a room at --kb-vt landed one keyboard-height too low (the conversation under the keys, an
 * empty screen above). The pan is undone with scrollTo(0, 0) right after the keyboard opens:
 * with offsetTop back at 0 both ways of drawing fixed elements agree.
 *
 * Diagnostics: localStorage "ttm-kb-debug" = "1" (admin page → keyboard diagnostics) shows the
 * measured numbers in a small box at the top of the screen while the keyboard is open.
 */
const DEBUG_KEY = "ttm-kb-debug"

function debugEnabled(): boolean {
  try {
    return window.localStorage.getItem(DEBUG_KEY) === "1"
  } catch {
    return false
  }
}

export function useKeyboardViewport(active: boolean): void {
  useEffect(() => {
    if (!active) return
    const vv = window.visualViewport
    if (!vv) return
    const root = document.documentElement
    let fullHeight = vv.height
    let shift = 0
    let frame = 0
    // Corrections made since the keyboard opened. iOS scrolls the page again after each one, and on
    // some versions measures fixed elements against the visible area instead of the page: an
    // unbounded loop then pushed the whole conversation off the screen (an empty screen above the
    // keys). So at most two corrections per opening, and a room that ends up outside the visible
    // area goes back to no shift.
    let corrections = 0
    const MAX_CORRECTIONS = 2
    // Undo iOS's pan of the visible area (a few tries per opening: iOS pans again while the
    // keyboard animates in).
    let resets = 0
    const MAX_RESETS = 4
    const unpan = () => {
      if (resets >= MAX_RESETS) return
      if (vv.offsetTop < 1 && window.scrollY < 1) return
      resets += 1
      window.scrollTo(0, 0)
      const se = document.scrollingElement
      if (se && se.scrollTop !== 0) se.scrollTop = 0
    }
    const debug = debugEnabled() ? document.createElement("div") : null
    if (debug) {
      debug.setAttribute("aria-hidden", "true")
      debug.style.cssText =
        "position:fixed;top:0;left:0;z-index:2147483647;max-width:100vw;padding:4px 6px;font:11px/1.35 ui-monospace,monospace;background:rgba(0,0,0,.78);color:#7fffb0;pointer-events:none;white-space:pre"
      document.body.appendChild(debug)
    }
    const report = (where: string) => {
      if (!debug) return
      const room = document.querySelector<HTMLElement>(".ttm-chat-immersive")?.getBoundingClientRect()
      const own = debug.getBoundingClientRect()
      debug.textContent = [
        `${where} kb=${root.hasAttribute("data-kb") ? 1 : 0} ua=${navigator.userAgent.match(/OS [\d_]+|Version\/[\d.]+/g)?.join(" ") ?? "?"}`,
        `vv h=${vv.height.toFixed(0)} top=${vv.offsetTop.toFixed(0)} pageTop=${vv.pageTop.toFixed(0)} full=${fullHeight.toFixed(0)}`,
        `win inner=${window.innerHeight} scrollY=${window.scrollY.toFixed(0)} doc=${document.documentElement.clientHeight}`,
        `room top=${room ? room.top.toFixed(0) : "-"} bottom=${room ? room.bottom.toFixed(0) : "-"} shift=${shift} fixedTop=${own.top.toFixed(0)}`,
        `resets=${resets} corrections=${corrections}`,
      ].join("\n")
    }
    const setShift = (value: number) => {
      shift = value
      if (shift === 0) root.style.removeProperty("--kb-shift")
      else root.style.setProperty("--kb-shift", `${shift}px`)
    }
    const visible = (room: HTMLElement) => {
      const r = room.getBoundingClientRect()
      return r.bottom > vv.offsetTop + 40 && r.top < vv.offsetTop + vv.height - 40
    }
    const correct = () => {
      frame = 0
      const room = document.querySelector<HTMLElement>(".ttm-chat-immersive")
      if (!room || !root.hasAttribute("data-kb")) return
      if (Math.abs(shift) > vv.height || !visible(room)) {
        setShift(0)
        return
      }
      if (corrections >= MAX_CORRECTIONS) return
      const diff = vv.offsetTop - room.getBoundingClientRect().top
      if (Math.abs(diff) < 1) return
      corrections += 1
      setShift(shift + diff)
      // Check the result on the next frame: off screen → undo.
      requestAnimationFrame(() => {
        const r = document.querySelector<HTMLElement>(".ttm-chat-immersive")
        if (r && root.hasAttribute("data-kb") && !visible(r)) setShift(0)
        report("check")
      })
    }
    const fit = () => {
      fullHeight = Math.max(fullHeight, vv.height)
      const open = vv.height < fullHeight * 0.75
      root.toggleAttribute("data-kb", open)
      root.style.setProperty("--kb-vh", `${vv.height}px`)
      root.style.setProperty("--kb-vt", `${vv.offsetTop}px`)
      if (!open) {
        corrections = 0
        resets = 0
        if (shift !== 0) setShift(0)
      }
      if (open) {
        unpan()
        if (!frame) frame = requestAnimationFrame(correct)
        window.dispatchEvent(new Event("ttm-keyboard-open"))
      }
      report("fit")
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
      debug?.remove()
      root.removeAttribute("data-kb")
      root.style.removeProperty("--kb-vh")
      root.style.removeProperty("--kb-vt")
      root.style.removeProperty("--kb-shift")
    }
  }, [active])
}
