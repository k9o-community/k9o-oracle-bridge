# Oracle Bridge API reference

For operators and integrators. The extension exposes two data surfaces and three grants, listed here. It exposes no function, route, webhook, table, schedule, setting or event, so the sections for those are omitted.

| Surface | Value |
|---|---|
| `analytics_read` | target `install-bound`, sink vendor `oracle` |
| `analytics_write` | target `install-bound`, source vendor `oracle` |
| `console`, `runtime_api`, `background_logic` | `null` |

| Grant | Qualifier |
|---|---|
| `databridge` `write_analytics` | `*` |
| `databridge` `read_analytics` | `*` |
| `egress` `fetch` | `@binding` |

The `egress` grant on `@binding` allows the host in the install's binding and no other host.

The extension returns no error code of its own. A connection failure comes from the platform driver or from the server; see the troubleshooting table in the [README](README.md#5-troubleshooting).
