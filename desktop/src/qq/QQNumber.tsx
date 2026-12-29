// Anchor columns on the units digit. Only changed digits move, even across 99 → 100.
export function QQNumber({ value }: { value: string | number }) {
  const digits = Array.from(String(value))
  return (
    <span className="qq-number" role="img" aria-label={String(value)}>
      {digits.map((char, index) =>
        /[0-9]/.test(char) ? (
          <span key={digits.length - index} aria-hidden="true" className="qq-digit">
            <span style={{ translate: '0 -' + Number(char) * 10 + '%' }} />
          </span>
        ) : (
          char
        )
      )}
    </span>
  )
}
