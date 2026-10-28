// 确认框：删除整子树等不可逆操作
export default function ConfirmDialog({
  title,
  message,
  confirmText = '确认删除',
  onConfirm,
  onCancel,
}: {
  title: string
  message: string
  confirmText?: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h4>{title}</h4>
        <p>{message}</p>
        <div className="modal-actions">
          <button onClick={onCancel}>取消</button>
          <button className="danger" onClick={onConfirm}>{confirmText}</button>
        </div>
      </div>
    </div>
  )
}
