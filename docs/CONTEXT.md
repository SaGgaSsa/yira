# Yira

Yira organizes a user's working environment as named workspaces with visual tiles.

## Language

**Workspace**:
The primary unit of work that names and preserves a user's working environment.
_Avoid_: Project, default workspace

**Workspace Configuration**:
The workspace-owned setup that defines one root folder and an initial command used to start work.
_Avoid_: Group configuration

**Workspace Type**:
The read-only type chosen when a Workspace is created. Valid types are **Canvas Workspace** and **Grid Workspace**.
_Avoid_: Workspace mode, layout preference

**Canvas Workspace**:
A Workspace Type that uses the freeform Canvas plus Focus View and Split View.
_Avoid_: Default workspace type

**Grid Workspace**:
A Workspace Type that uses Grid View plus Focus View, with a fixed split-tree layout and no Canvas or Split View.
_Avoid_: Canvas layout preset, toggleable grid mode

**Grid View**:
The split-tree tile layout used by Grid Workspaces. Grid View represents every Tile in the Workspace and is persisted as Grid JSON.
_Avoid_: Canvas grid, Split View

**Workspace Root Folder**:
The user-selected folder that represents where work happens for a workspace.
_Avoid_: Workspace storage path, workspace path

**First Workspace Setup**:
The first-run flow where the user names and configures the initial workspace.
_Avoid_: Default workspace, auto-created workspace

**Workspace Deletion**:
The destructive action that removes a workspace from the user's workspace list.
_Avoid_: Reset, archive

**Keyboard Shortcut**:
A documented key combination that triggers a Yira action.
_Avoid_: Hotkey, keybinding

**Focus View**:
The single-panel tile view currently labeled `Focus`.
_Avoid_: Fullview, single view

**Reading Mode**:
A Focus View variant that limits Terminal Tiles and the maximized Agent Session to a centered 110-column reading width. Pressing Focus again toggles it. It is a global setting.
_Avoid_: Zen mode, narrow mode

**Split View**:
The two-panel tile view.
_Avoid_: Splitview, split mode

**Tile**:
A workspace item that represents one tool or piece of working state.
_Avoid_: Window, panel, widget

**Files Tile**:
A tile that browses the workspace root folder.
_Avoid_: File explorer without workspace

**Terminal Tile**:
A tile that provides a shell for the workspace.
_Avoid_: File explorer, command runner

**Agents View**:
A session-only workspace view for live Agent Sessions. It covers the workspace layout while open and does not persist as Canvas or Grid state.
_Avoid_: Agent Tile, persisted view mode

**Agent Session**:
A live provider session shown in Agents View, identified by a synthetic runtime target rather than a workspace Tile. By default it works in the workspace folder; it can start in a new Git worktree limited to chosen repositories, with a generated or chosen name, or in an existing one. Closing it only removes a worktree it created.
_Avoid_: Tile, Terminal Tile

**Workspace Replica**:
The folder an Agent Session starts in when its worktree belongs to a container workspace, one whose folder is not a Git repository. Chosen modules are real worktrees or links to them; everything else in the container is a link, so instructions, agent settings and sibling modules resolve as they do in the container. Yira creates its links and removes only those.
_Avoid_: Copy, mirror

**Terminal Attention**:
Session-only runtime state for a Terminal Tile that receives new output while it is not being attended.
_Avoid_: Unread Output, Needs Attention

**Tile Creation Availability**:
The app-wide preference that controls which configurable tile types appear in normal creation surfaces.
_Avoid_: Tile visibility, tile deletion

**Workspace Initial Command**:
The workspace-level command that runs before a terminal tile's own startup command.
_Avoid_: Group startup command, legacy group command

**Workspace Terminal History**:
A Workspace Configuration option that keeps command history separate per Workspace for compatible Terminal Tiles.
_Avoid_: Terminal buffer persistence, terminal session persistence, Terminal Attention

**Terminal Startup Command**:
The terminal tile-level command that runs after the workspace initial command.
_Avoid_: Workspace initial command

**Work**:
A goal with criteria that the user splits into **Work Tasks** across one or more Workspaces. It moves through the stages Define, Design, Implement, Test, Review, and Done; a short Work skips Design and Review.
_Avoid_: Project, board, epic

**Work Task**:
A part of a **Work** that belongs to exactly one Workspace and can depend on other Work Tasks.
_Avoid_: Card, ticket

**Stage Bot**:
The Bot that does the Design, Implement, Test, or Review stage of a **Work**, with another one for a Workspace if needed. Without one, the user opens a regular agent. New Works take theirs from the settings.
_Avoid_: Assignee, worker

**Work Report**:
What the Test or Review session of a **Work Task** found. With a failure, the task goes back to Implement; without one, the user decides if it passes.
_Avoid_: Evidence, comment

**Work Decision**:
A choice recorded in a **Work** with its reason, made by the user or by an agent.
_Avoid_: Note, comment

**Work Area**:
What a **Work Decision** is about, from a fixed list. An agent gives one or two only to a decision that other Work Tasks or later Works must respect; without one, it is a detail of its Work Task.
_Avoid_: Tag, topic, category

**Not Done**:
Something left out of a **Work** on purpose, with the reason and when to pick it up again.
_Avoid_: Backlog, pending

## Relationships

- A **Workspace** has one **Workspace Configuration**
- A **Workspace** has one immutable **Workspace Type**
- Missing or legacy **Workspace Type** values normalize to **Canvas Workspace**
- A **Canvas Workspace** exposes Canvas, Focus View, and Split View
- A **Grid Workspace** exposes Grid View and Focus View only
- A **Grid Workspace** persists Grid JSON separately from Canvas JSON
- A **Grid Workspace** can contain at most 24 **Tiles**
- A **Workspace Configuration** has at most one root folder
- A **Workspace Root Folder** is distinct from the workspace storage location
- A **First Workspace Setup** creates the first **Workspace**
- Opening a folder activates an existing **Workspace** with that **Workspace Root Folder**
- Opening a folder that does not belong to an existing **Workspace** does not create a **Workspace**
- A **Workspace** contains zero or more **Tiles**
- A **Work** involves one or more **Workspaces** and is stored app-wide, not in a **Workspace**
- A **Work Task** can start only when the Work Tasks it depends on are done
- An **Agent Session** opened from a **Work** can record decisions and questions only in that **Work**
- A newly created **Workspace** can contain zero **Tiles**
- Deleting the last **Workspace** returns the app to **First Workspace Setup**
- **Workspace Deletion** requires confirming the exact **Workspace** name
- A **Files Tile** requires its **Workspace** to have a root folder
- A **Terminal Tile** can exist without a root folder
- A **Terminal Tile** runs the **Workspace Initial Command** before its **Terminal Startup Command**
- An **Agents View** requires an effective agent provider enabled for its **Workspace**
- An **Agents View** is session-only and does not persist layout state
- An **Agent Session** is not a **Tile**
- An **Agent Session** can use a new or existing Git worktree, neither by default
- **Terminal Attention** is session-only and is not persisted in a **Workspace**
- **Terminal Attention** is cleared when its **Terminal Tile** is attended
- **Workspace Terminal History** belongs to **Workspace Configuration**
- **Workspace Terminal History** applies to new compatible **Terminal Tile** sessions
- **Workspace Terminal History** is distinct from terminal buffer, terminal session persistence, and **Terminal Attention**
- **Tile Creation Availability** affects only normal tile creation
- **Tile Creation Availability** is an app-wide preference
- **Tile Creation Availability** can hide Note, Browser, Timer, and Files creation
- A **Terminal Tile** is always available for normal creation
- Legacy `kanban` tiles are dropped from loaded Canvas/Grid state
- Disabling tile creation preserves existing **Tiles**

## Example Dialogue

> **Dev:** "Should the terminal startup command and root folder live in the Terminal Tile?"
> **Domain expert:** "No, they belong to the Workspace Configuration."

> **Dev:** "Can a Files Tile open without a root folder?"
> **Domain expert:** "No, Files is blocked until the Workspace Configuration has a root folder."

> **Dev:** "Is the Workspace path the same as the root folder?"
> **Domain expert:** "No, the root folder is the user-selected working folder; storage location is separate."

> **Dev:** "When opening a folder, should the user name the Workspace first?"
> **Domain expert:** "No. Opening a folder only switches to an existing Workspace; create a new Workspace through Workspace Setup."

> **Dev:** "Can a Workspace change from Canvas to Grid later?"
> **Domain expert:** "No, Workspace Type is chosen at creation and remains read-only."

> **Dev:** "Does Grid View use Canvas positions?"
> **Domain expert:** "No, Grid View owns a separate split tree and ignores Canvas x/y positions."

> **Dev:** "Can a Terminal Tile open without a root folder?"
> **Domain expert:** "Yes, the Terminal can still use the shell default when the Workspace has no root folder."

> **Dev:** "If Timer creation is disabled, should existing Timer Tiles disappear?"
> **Domain expert:** "No, Tile Creation Availability controls creation only; existing Tiles remain visible and usable."

> **Dev:** "If both Workspace and Terminal define commands, which runs first?"
> **Domain expert:** "The Workspace Initial Command runs first, then the Terminal Startup Command."

> **Dev:** "Should we create a Default workspace automatically?"
> **Domain expert:** "No, the first workspace should come from First Workspace Setup."

> **Dev:** "Should First Workspace Setup create starter Tiles?"
> **Domain expert:** "No, it creates the Workspace only."

> **Dev:** "If the last Workspace is deleted, do we recreate Default?"
> **Domain expert:** "No, deleting the last Workspace returns the app to First Workspace Setup."

> **Dev:** "Should deleting a Workspace require typing 'delete'?"
> **Domain expert:** "No, the user should type the exact Workspace name."

## Flagged Ambiguities

- "group configuration" was used for folders and startup command; resolved: this is **Workspace Configuration**.
- "folders" was used broadly; resolved: a **Workspace Configuration** has one root folder, not a list of folders.
- "workspace path" can mean storage or work location; resolved: **Workspace Root Folder** is the user-selected work location and is separate from storage.
- "default workspace" suggested an automatically created workspace; resolved: the first workspace comes from **First Workspace Setup**.
- "initial command" and "startup command" were both used for terminal launch behavior; resolved: workspace-level command runs first, tile-level command runs second.
- "group startup command" is not part of the domain model; resolved: command behavior belongs only to **Workspace Initial Command** and **Terminal Startup Command**.
- "groups" referred to an early tile-grouping feature; resolved: tile groups were removed and are not part of the domain model.
- "show tile type" can mean creation or existing visibility; resolved: **Tile Creation Availability** controls only normal creation surfaces.
- "grid" can mean Canvas grid lines or **Grid View**; resolved: **Grid View** belongs only to **Grid Workspace** and is not a Canvas setting.
