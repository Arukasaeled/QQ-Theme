// Anchor columns on the units digit. Only changed digits move, even across 99 → 100.
export function QQNumber({ value }: { value: string | number }) {
  const text = String(value)
  return (
    <span className="qq-number" aria-label={text}>
      {Array.from(text, (char, index) =>
        /[0-9]/.test(char) ? (
          <span key={text.length - index} aria-hidden="true" className="qq-digit">
            <span style={{ translate: '0 -' + Number(char) * 10 + '%' }}>
              {'0\n1\n2\n3\n4\n5\n6\n7\n8\n9'}
            </span>
          </span>
        ) : (
          char
        )
      )}
    </span>
  )
}
