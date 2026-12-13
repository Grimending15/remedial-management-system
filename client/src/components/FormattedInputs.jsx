export function DateInput({ value, onValueChange, className, required = false, ...props }) {
  return (
    <input
      {...props}
      required={required}
      type="date"
      lang="en-GB"
      value={value ? String(value).slice(0, 10) : ''}
      onChange={(event) => onValueChange(event.currentTarget.value)}
      className={className}
    />
  );
}

export function TimeInput({ value, onValueChange, className, required = false, ...props }) {
  const displayValue = value ? String(value).slice(0, 5) : '';
  return (
    <input
      {...props}
      required={required}
      type="time"
      lang="en-GB"
      value={displayValue}
      onChange={(event) => onValueChange(event.currentTarget.value)}
      className={className}
    />
  );
}
