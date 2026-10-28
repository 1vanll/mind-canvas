import { createApp } from './index'
import { loadConfig } from './config'

const config = loadConfig() // 启动即校验配置，缺 vaultRoot 早失败
const port = Number(process.env.PORT ?? 5170)
// 仅本机可访问：vault 读写与 claude 代理不暴露到局域网
createApp(config).listen(port, '127.0.0.1', () => {
  console.log(`[MindCanvas] server: http://127.0.0.1:${port}  vault: ${config.vaultRoot}`)
})
