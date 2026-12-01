# Oracle Bridge usage guide

For integrators and operators. Each task starts from a project and ends in a result you can check. The extension is a declaration of two data surfaces that a platform driver runs. It has no function, route or Console page to call. The [README](README.md) has the requirements, limits and troubleshooting, and the [API reference](api-reference.md) lists the surfaces and grants.

## Contents

1. [Bind the bridge to your server](#1-bind-the-bridge-to-your-server)
2. [Follow the data from end to end](#2-follow-the-data-from-end-to-end)
3. [Stop it and remove it](#3-stop-it-and-remove-it)

## 1. Bind the bridge to your server

**Goal:** Give the project a Oracle Bridge install that is bound to your Oracle Database instance.

**Before you start**

- A project, and permission to install an extension in it.
- The connection details of your server.
- If your deployment restricts outbound traffic, the host and port in the binding are allowed.

**Steps**

1. Install Oracle Bridge (`oracle-bridge`) from the catalogue.
2. Bind the install to your server in the Console. The binding holds the connection details. The bridge has no install setting of its own.
3. Open the install's permissions.

**Check**

- The permissions list `databridge` `write_analytics` and `databridge` `read_analytics` with qualifier `*`, and `egress` `fetch` with qualifier `@binding`.
- The install declares the surfaces `analytics_read` and `analytics_write`, both with target `install-bound`, and no Console page, runtime API or background logic.

**When it goes wrong**

- The server cannot be reached from the platform: allow the host and port in the binding on your network.
- The server refuses the login: correct the credentials in the binding.

**Next:** Follow the data from end to end.

## 2. Follow the data from end to end

**Goal:** Know what arrives, where it is kept and what leaves.

| Step | What happens |
|---|---|
| In | Rows and changes are read from the server named in the binding into a dataset (`analytics_read`). |
| Held | The extension stores nothing in your project. |
| Out | A dataset is written to a table on the host in the binding (`analytics_write`). The platform driver sends data only to that host. |

**Check:** the grants in [task 1](#1-bind-the-bridge-to-your-server) show the host as `@binding`.

**Next:** Stop it and remove it.

## 3. Stop it and remove it

**Goal:** Stop the bridge and leave nothing behind.

**Steps**

1. Remove the install from the project.
2. If you enabled change capture or created a database user for the bridge, remove them on the database.

**Check**

- The project no longer lists the install or its grants.
