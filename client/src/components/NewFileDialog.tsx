// 新建树文档：默认存到配置的 workspace 目录（store.workspaceDir）；只填文件名（自动 .md），不自动建根结点
import { useState } from 'react'
import { useAppStore } from '../store'
import { api } from '../api'

export default function NewFileDialog() {
  const { setDialog, openFile, loadFiles, workspaceDir } = useAppStore()
  const [name, setName] = useState('')
  const [dir, setDir] = useState(workspaceDir)
  const [err, setErr] = useState('')

  const submit = async () => {
    const clean = name.trim().replace(/\.md$/i, '')
    if (!clean) {
      setErr('请填写文件名')
      return
    }
    const folder = dir.trim().replace(/\/+$/, '')
    const path = `${folder}/${clean}.md`
    try {
      const res = await api.newFile(path, clean)
      await loadFiles()
      await openFile(res.path ?? path)
      setDialog(null)
    } catch (e: any) {
      setErr(e?.status === 409 ? '文件已存在' : `创建失败：${e?.code ?? e?.message}`)
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal">
        <h4>🌱 新建树文档</h4>
        <div className="newf-form">
          <label>文件名（自动补 .md）</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="如：如何缩短线上故障定位时间" autoFocus />
          <label>存放目录（默认 {workspaceDir}）</label>
          <input value={dir} onChange={(e) => setDir(e.target.value)} placeholder={workspaceDir} />
          {err && <div className="newf-err">{err}</div>}
        </div>
        <div className="modal-actions">
          <button onClick={() => setDialog(null)}>取消</button>
          <button className="primary" onClick={() => void submit()}>创建并打开</button>
        </div>
      </div>
    </div>
  )
}
