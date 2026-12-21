# DSH Sidechain

[中文](README.md)

Sidechain lets you ask a quick question or start a separate conversation without interrupting your main DSH session.

## Start in the sidebar

Open the right sidebar and choose **New side conversation**. If a tab is already open, click **+** first. Press Enter to send or Shift + Enter for a new line. Switching tabs preserves your draft. Sending the first message creates the child session and opens the native chat for follow-ups.

## Commands

| Command | What it does |
| --- | --- |
| `/btw <question>` | Ask a one-off question in the background. The main conversation stays available. |
| `/side <question>` | Start a side conversation you can continue in its own thread. |
| `/side list` | List the current session's direct child conversations. |

Type `/` to find these commands in DSH's native command menu.

Sidechain uses `/side` by default. When the official experimental Sidechat plugin is enabled, its `/side` opens a branch. Use `/sc <question>` to ask Sidechain directly and `/sc list` to list child sessions. Disabling Sidechat restores `/side`. The `/btw` command and **New side conversation** sidebar entry stay available.

Side conversations use the current session's completed history as context and keep their messages and tool activity in a separate thread. Both commands open the native DSH sidebar; multiple side conversations appear as tabs in the same sidebar. `/side` supports follow-up messages, while `/btw` is read-only in the Sidechain UI and intended for one-off questions.

## Install

### From the plugin market

In DSH Web or Desktop, enable **Custom plugin indexes** under **Plugins → Experimental plugins → More**, then open **Discover → Add index source** and enter:

```text
https://omdsh-dev.github.io/dsh-sidechain/index.json
```

This URL is for **Add index source**. If using the **Install plugin** input instead, enter `github:omdsh-dev/dsh-sidechain`.

Find **Sidechain**, check that your DSH version is supported, and install it. Sidechain `0.3.0-rc.4` supports DSH `0.3.0-rc.1` through `0.3.0-rc.4`. This project's index lists only the most recently published plugin version.

You can also install Sidechain using the indexes provided by [DSH Market](https://dsh.market/) or [dshfind](https://dshfind.com/zh). Copy the index URL from either site into DSH's **Discover → Add index source**, then search for **Sidechain** and install it.

### Install or remove on Desktop

The standalone CLI cannot manage the Desktop profile. In Desktop, use the plugin market or enter `github:omdsh-dev/dsh-sidechain` in **Install plugin**. Use the Desktop plugin manager to uninstall Sidechain.

### Install on Web from the command line

Run the following command and restart DSH Web.

```sh
dsh plugin --profile web add github:omdsh-dev/dsh-sidechain
```

To uninstall Sidechain, run the following command and restart DSH Web.

```sh
dsh plugin --profile web remove @dsh-external/dsh-sidechain
```

## Optional tool limits

By default, side conversations inherit the tools available to the DSH session. You can set an allow-list for side conversations:

```yaml
- insert:
    - id: dsh-sidechain
      name: '@dsh-external/dsh-sidechain'
      config:
        readOnlyTools:
          - read
          - grep
          - glob
```

Sidechain filters and blocks tool calls outside this list; the main session is unaffected. DSH sandbox and approval settings still apply.

## Notes

- Both `/side` and `/btw` require a question. Forks include completed turns only, not a turn that is still running.
- `/side list` lists all direct child conversations in the session, not only threads created by Sidechain.
- `/btw` is read-only in Sidechain's UI. DSH still stores it as a continuable child session, so other clients or direct API access may allow continuing it.
- Desktop and Web use separate profiles. Install the plugin separately for each.
