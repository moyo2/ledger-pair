# Ledger Pair

**[Try the live demo](https://moyo2.github.io/ledger-pair/)**

A small Node.js command-line utility that compares two CSV exports by exact reference and amount. It produces JSON and never changes either input file. All example records are fictional.

## Quick start

Requires Node.js 20 or newer, with no packages to install.

```sh
node ledger-pair.mjs examples/left.csv examples/right.csv
node --test
```

The demo reports one match, one amount mismatch, two unmatched references and one ambiguous duplicate. Exit code `1` is expected for that demo.

## CSV and output

Each UTF-8 file (optional byte order mark, LF or CRLF) needs the header `reference,amount`, in either order. Quoting and escaped double quotes are supported in records; embedded newlines are not. Empty lines are ignored. Leading and trailing spaces in fields are ignored. References are case-sensitive; leading zeros distinguish references. Amounts use a decimal point, up to 30 digits before it and up to two digits after it. Negative amounts are supported. Commas, currency symbols, and scientific notation are rejected. Input files are limited to 8 MiB each and data lines to 1024 characters.

Use comparable exports with the same currency and sign convention. The tool does not convert currencies, round amounts, handle split payments, or infer matches. Each reference yields one result, including source line numbers and amounts as signed strings in minor units (`1200.50` is `"120050"`). A duplicate on either side is always ambiguous, even if the amounts agree. This is a review aid, not a final accounting decision. JSON contains the references from the input, so keep any real-data output private.

| Exit | Meaning |
| --- | --- |
| 0 | All references matched (also used for `--help`) |
| 1 | Comparison completed and contains unmatched, mismatched or duplicate entries |
| 2 | Invalid invocation, bad data or unreadable input; details go to standard error |

## License

MIT. See [LICENSE](LICENSE).
