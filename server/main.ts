import { createApp } from './index'
import { loadConfig } from './config'

const config = loadConfig() // 启动即校验配置，缺 vaultRoot 早失败
const port = Number(process.env.PORT ?? 5170)
createApp(config).listen(port, () => {
  console.log(`[MindCanvas] server: http://localhost:${port}  vault: ${config.vaultRoot}`)
})
