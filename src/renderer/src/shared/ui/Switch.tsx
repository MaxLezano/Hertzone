type Props = { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }

export function Switch({ checked, onChange, disabled, label }: Props) {
  return (
    <span className="switch">
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="switch-track">
        <span className="switch-thumb" />
      </span>
    </span>
  )
}
