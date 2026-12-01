# Oracle Bridge

The Oracle Bridge (slug `oracle-bridge`) connects K9O datasets to Oracle Database instance: it reads from Oracle Database into a dataset, and writes a dataset out to it. The connection comes from the install's binding, and a platform driver runs the two data surfaces. The extension is a declaration and has no function, route, table or Console page.

## Contents

1. [Quick start](#1-quick-start)
2. [What it does and does not do](#2-what-it-does-and-does-not-do)
3. [Requirements](#3-requirements)
4. [Install and configure](#4-install-and-configure)
5. [Troubleshooting](#5-troubleshooting)
6. [What it stores and where it sends data](#6-what-it-stores-and-where-it-sends-data)
7. [Limits](#7-limits)
8. [Placeholders](#8-placeholders)
9. [Where to go next](#9-where-to-go-next)

## 1. Quick start

1. Install Oracle Bridge (`oracle-bridge`) in your project from the catalogue ([section 4](#4-install-and-configure)).
2. Bind it to your Oracle Database instance in the Console by giving the connection details in the binding ([section 3](#3-requirements) lists what the server needs). The binding holds the connection and the host; the credentials stay in the platform's credential custody.
3. If your deployment restricts outbound traffic, allow the platform to reach the host and port in the binding.

Once the bridge is bound, a dataset the binding feeds or reads is queried with SQL through the SDK (`@k9o/core`, `K9O_API_KEY` in the environment):

`snippets/illustrative/query-the-dataset.ts`

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```ts
import { createClient, KError } from "@k9o/core";

const k9o = createClient({
  orgSlug: "<org-slug>",
  projectSlug: "<project-slug>",
  apiKey: process.env.K9O_API_KEY,
});

try {
  const { data, meta } = await k9o.query("SELECT * FROM dataset.<dataset-slug> LIMIT 10");
  console.log(data, meta.truncated);
} catch (e) {
  if (e instanceof KError) console.error(e.code, e.message);
  else throw e;
}
```

`query` returns `{ data, meta }`: `data` is the array of rows and `meta.truncated` is `true` when the row cap cut the result short. A failure throws `KError`, and the catch block prints its `code` and `message`.

The [usage guide](usage-guide.md) walks through the tasks. The `<org-slug>`, `<project-slug>` and `<dataset-slug>` placeholders are listed in [section 8](#8-placeholders).

## 2. What it does and does not do

**It does**

- Declare one analytics read surface (`analytics_read`, target `install-bound`, sink vendor `oracle`) and one analytics write surface (`analytics_write`, target `install-bound`, source vendor `oracle`).
- Declare the `databridge` grants `read_analytics` and `write_analytics` for those two surfaces, and an `egress` grant for the host in the install's binding.
- Take the connection from the install's binding, so the manifest holds no connection string, no password and no host.

**It does not**

- Serve a Console page, a runtime API or background logic.
- Declare a schema, tables or migrations.
- Declare any `documents`, `collections`, `attributes` or `webhooks` grant.
- Carry a pricing block.
- Enable change capture or create a database user or role on your server. You do that on the database.

## 3. Requirements

| Need | Detail |
|---|---|
| Server | An Oracle Database instance the platform can reach over the network. |
| Binding | The connection details for that server, set when the bridge is bound to a project. The egress host comes from the binding. |
| Network | Allow outbound traffic from the platform to the host and port in the binding if your deployment restricts it. |
| Change capture | For changes to be read, change logging (for example supplemental logging) is set up on the source database by you. |

Grants the manifest declares:

| Grant | Qualifier |
|---|---|
| `databridge` `write_analytics` | `*` |
| `databridge` `read_analytics` | `*` |
| `egress` `fetch` | `@binding` (the host in the install's binding) |

## 4. Install and configure

Install the bridge in the project from the catalogue, then bind it to your Oracle Database instance. The bridge has no install settings of its own: no route, no hook and no setting. The connection details come from the binding.

| Surface | Value |
|---|---|
| `analytics_read` | target `install-bound`, sink vendor `oracle` |
| `analytics_write` | target `install-bound`, source vendor `oracle` |
| `console`, `runtime_api`, `background_logic` | none |

## 5. Troubleshooting

The bridge returns no error code of its own.

| You see | Cause | Fix |
|---|---|---|
| The platform cannot reach the server | The host or port in the binding is wrong, or a network rule blocks the platform. | Correct the binding. Allow the platform to reach the host and port. |
| The server refuses the login | The credentials in the binding are wrong or lack the privileges the read or write needs. | Correct the credentials in the binding, or grant the privileges on the database. |
| Changes are not read | Change capture is not enabled on the source. | Enable change capture on the database. |

## 6. What it stores and where it sends data

The extension stores nothing: it has no tables and no migrations. Data moves between the platform and the Oracle Database instance named in the binding, and to no other host. The host and port to allow-list are the ones in the binding.

## 7. Limits

| Limit | Value |
|---|---|
| Request body size, rate, timeout | none set by the extension; the platform applies its own |

## 8. Placeholders

| Placeholder | Stands for | Where to find it |
|---|---|---|
| `<org-slug>` | Your organization slug. | The Console, in the organization settings. |
| `<project-slug>` | The slug of the project the extension is installed in. | The Console, in the project settings. |
| `<dataset-slug>` | The dataset the binding reads from or writes to. | The operator who created the binding, or the Datasets page in the Console. |

## 9. Where to go next

- [Usage guide](usage-guide.md): bind the bridge, follow the data, stop and remove it.
- [API reference](api-reference.md): the surfaces and the grants.
