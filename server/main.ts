import { spawn } from 'node:child_process'
import { createApp } from './index'
import { loadConfig } from './config'

const config = loadConfig() // 启动即校验配置，缺 vaultRoot 早失败
const port = Number(process.env.PORT ?? 5170)

/** 启动后用系统默认浏览器打开页面；设置 MINDCANVAS_NO_OPEN=1 可关闭（失败静默，不影响服务） */
function openBrowser(url: string): void {
  if (process.env.MINDCANVAS_NO_OPEN === '1') return
  try {
    const child =
      process.platform === 'win32'
        ? spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true })
        : process.platform === 'darwin'
          ? spawn('open', [url], { stdio: 'ignore', detached: true })
          : spawn('xdg-open', [url], { stdio: 'ignore', detached: true })
    child.on('error', () => { /* 没装打开命令时忽略，用户可手动访问 */ })
    child.unref()
  } catch { /* 忽略 */ }
}

// 仅本机可访问：vault 读写与 claude 代理不暴露到局域网
createApp(config).listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${port}`
  console.log(`[MindCanvas] server: ${url}  vault: ${config.vaultRoot}`)
  openBrowser(url)
})
