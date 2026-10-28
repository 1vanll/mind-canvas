// 确认框：删除/分离等不可逆操作；有 anchor 时贴在结点旁
import DialogShell from './DialogShell'

export default function ConfirmDialog({
  title,
  message,
  confirmText = '确认删除',
  anchor,
  onConfirm,
  onCancel,
}: {
  title: string
  message: string
  confirmText?: string
  anchor?: { x: number; y: number }
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <DialogShell anchor={anchor} onClose={onCancel} className="confirm-modal" width={420}>
      <h4>{title}</h4>
      <p>{message}</p>
      <div className="modal-actions">
        <button onClick={onCancel}>取消</button>
        <button className="danger" onClick={onConfirm}>{confirmText}</button>
      </div>
    </DialogShell>
  )
}
