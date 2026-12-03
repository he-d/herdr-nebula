// Lists a local Windows folder with PowerShell. `-Command` joins all its arguments into one
// script, so the folder can't be an argument of its own (a space in it would split it): it goes
// into the script as a single-quoted literal, where nothing but quote marks needs escaping, by
// doubling. PowerShell takes the typographic single quotes as quote marks too. Names come back
// as UTF-8, so umlauts and other scripts survive.
export const psQuote = (text) => `'${String(text).replace(/['‘’‚‛]/g, "$&$&")}'`;

export function windowsListing(path) {
  return ["-NoProfile", "-NonInteractive", "-Command",
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8; " +
    `@(Get-ChildItem -LiteralPath ${psQuote(path)} -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ` +
    "ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)) } }) | ConvertTo-Json -Compress"];
}
