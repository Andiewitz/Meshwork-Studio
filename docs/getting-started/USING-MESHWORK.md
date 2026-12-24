# Your first project

This guide walks through opening a project, making a small edit, and checking
that it saved. You need the address of a Meshwork installation and an account
that can sign in. If you are setting up the application on your own computer,
start with [local setup](CONTRIBUTING.md). Account creation and email
verification depend on how the installation is configured; ask its operator
if you cannot sign in.

## Create and open a project

1. Open the installation in your browser and sign in. You may already have a
   project; open it if you want to use that instead.
2. On the projects page, choose **New project**. Enter a project name and
   choose **Create project**.
3. Open the project. If the starter chooser appears, choose an example or
   **Start blank**. The canvas is the editing area where your diagram lives.

If creation fails, read the message shown in the app. For an account or access
problem, contact the installation operator. A project can also have a view-only
role; you need edit access to change its canvas.

## Map a GitHub repository

1. Choose **See Your Project** in the dashboard sidebar. Enter a GitHub URL
   or `owner/repository`. To try it with Meshwork itself, select
   **Andiewitz/Meshwork-Studio**.
2. For a private repository, expand **Private repository**. Use a fine-grained
   token limited to that repository with read-only **Contents** access.
   Meshwork forwards it to GitHub for the scan and does not save it.
3. Choose **Map repository**. The preview uses the default branch. Select a
   single module in **Preview** to follow its connections. The saved project
   includes the whole map.
4. Inspect **Repository evidence**. The scan reads the tree and up to ten
   dependency manifests. Without recognized manifests, the map shows
   top-level entries. A library in a manifest is a clue to verify. For
   example, a Redis client alone cannot tell you which server runs Redis.
5. Optionally choose **Review with Gemini**. This sends the listed paths and
   detected library names to Gemini. Compare its suggested names and roles
   with the original using **Show original**. The underlying connections
   come from the scan.
6. Choose **Create editable project**. The project menu links to the source
   repository. Choose **Check GitHub for updates** and then **Map repository**
   to compare the latest revision with your saved project. A new scan can be
   saved as a separate project, keeping your earlier edits intact.

## Work with Cleo

Choose the cat icon in the editor toolbar or **Open AI chat** in the project menu. The assistant
sits alongside the canvas on a desktop and below it on a phone. Collapse it
to keep the conversation while using the full canvas.

- **Check diagram** runs locally. It flags unconnected components, repeated
  names and unlabeled connections. It works without a model key.
- For a design request, try “Ask me about delivery guarantees before adding
  a worker to process orders.” If a decision affects the diagram, Cleo can
  pause to ask questions. Pick options or type your own answers, then choose
  **Continue with answers**. Review proposed changes and use Undo as needed.
- Turn on **Web search** for a single question about current documentation.
  Only that question goes to Gemini with Google Search. Check the source
  links before using the answer. Search cannot edit the diagram. A subsequent
  normal chat message can use that answer and the canvas as context.

Normal chat sends conversation and diagram context to the selected provider.
Use **AI chat options** to choose a model and restrict edits to a selection.
For a personal Gemini key, open **Settings → API keys**, add the key, and
select the personal model in chat or **My Gemini key** in the importer.
The application key is configured on the server with `GEMINI_API_KEY`.

## Draw from a connected assistant

On a deployment with Connector Service enabled, open **Settings → MCP / Connectors**.
Copy the HTTPS URL and add it as a custom MCP connection in a supported assistant.
Sign in and approve the connection you started. Return to settings to choose
projects and select **Save access**. Each assistant starts with no project access.

Enable **Allow creating new projects** to try “Create a private diagram of a
checkout service and its database, then show me the result.” New projects get
conservative access for the assistant that created them. Choose **Open in
Meshwork** to work directly in the editor.

**Read only** allows inspection. **Conservative** adds components and arrows,
renames components and changes colors. **Full control** also allows rearranging
the canvas and proposing destructive changes. Review the before and after
images in **Recent activity**. Only your approval in Meshwork can apply a
removal or replacement. If the diagram changed, ask for a new proposal.

Use **Restore…** to review and restore a previous version within 30 days.
**Disconnect** ends that assistant's access and leaves your projects intact.

## Browse components

Choose **Add component** (+) in the bottom toolbar. Browse by group or search
by name, technology or purpose. Try `postgres` to find **Database** or
`workflow decision` to find the diamond. Press **Enter** to insert the first
match, use the arrow keys to pick another, or press **Escape** to cancel.

The toolbar finds an open spot near the center of the canvas. To place a
component at a specific point, right-click there and choose a suggestion or
**Browse all nodes**. To draw a connection as you go, select an existing
component and choose **Add connected step**.

## Trace an order through a system

Choose **Order processing** in a new project. Follow the blue path from
Storefront through Gateway to Orders API. The API writes to Postgres. The
dashed arrows show an `OrderPlaced` event traveling through the queue to
Fulfillment.

1. Select **Fulfillment** and choose **Add connected step**.
2. Search for **Redis**, choose **Cache**, and enter **Job cache** as the
   display name. Keep **Sync call** and enter **SET** as the arrow label.
3. Choose **Add and connect**. Undo removes the cache and its arrow together.
   Redo restores both. To connect to a component you already drew, choose
   **On canvas** in the same dialog.
4. Press **Ctrl/⌘ 0** to see the whole system. Select an arrow to edit its label.

Press **V** to select and **H** to pan. In Select mode, drag a rectangle
around a group and press **Ctrl/⌘ D** to duplicate it with its internal
connections. The copies become the selection. Right-click the selection to
align components or space three or more evenly. Press **?** for shortcuts.

## Fold a selection

1. In **Order processing**, select **Gateway**. Hold **Ctrl** on Windows or
   Linux, or **⌘** on Mac, and click **Orders API** and **Postgres**.
2. Choose **Fold** in the selection toolbar or press **Ctrl/⌘ G**. Name the
   stack **Checkout** and press **Enter**. The HTTPS and OrderPlaced arrows
   stay visible. One **Undo** brings back the three components.
3. Drag **Checkout** to move the three components together. Click it to open
   them in place. If a component would overlap another item, check the preview.
   **Cancel** leaves the stack closed so you can move it. **Open anyway**
   keeps the positions you drew.
4. Click the stack name above the open group to fold it again. The pencil
   renames it. **Ungroup** removes the frame and keeps the components and
   connections. Open the stack before connecting a new arrow to a member.

A stack holds at least two ungrouped components on the same canvas. Containers,
their children and nested stacks are excluded. Search can still find a component
inside a closed stack.

Editors save the open or closed state with the drawing. Viewers and presenters
can explore stacks locally. In a presentation, follow HTTPS to **Checkout** and
click the arrow on the stack. The walkthrough continues from **Gateway**.
Folding is visual. Guest links show the individual top-level components, so
keep sensitive information off the shared canvas.

## Present a request

1. In **Order processing**, select **Storefront** and choose **Present diagram**
   in the toolbar. On a phone, open **Project menu → Presentation mode**.
   With no selection, click a starting component on the map or choose it from
   the list and press **Start**.
2. Press **→** twice or choose **Autoplay**. At **Orders API**, the walkthrough
   pauses so you can explain the two outgoing arrows.
3. Press **1** to show the Postgres write. Press **←** to return to Orders API,
   then **2** to follow the event to the queue. Choose **Next** to reach
   **Fulfillment**. The two paths describe different parts of the same order.
4. Press **O** to toggle the overview, **Home** to restart or **Esc** to leave.
   If the browser leaves fullscreen first, press **Esc** again.

Playback follows outgoing arrows and stops at forks, repeated components and
the end of a path. Use the buttons to continue manually. The walkthrough
shows a read-only snapshot of the current canvas. Reopen it to see edits
made during your talk. Update component descriptions and arrow labels in
the editor to change what your audience sees.

## Make an edit and check the save

Choose **Add component** in the canvas toolbar to search the component catalog.
Click a component to place it, then drag it in Select mode. Double-click a
component to edit its name. Drag from a connection handle to another component
to connect them. The header shows **Saving...**, **All changes saved**, or
**Unsaved changes**.
Wait for **All changes saved**, then reopen the project to check your edit is
still there. Automatic saving requires a working connection.

If you see **Saving paused**, choose **Review**. The app can export the local
draft before loading the saved server version. Loading that version replaces
the draft in the editor, so export first if you want to keep your work. A local
browser draft is a recovery aid, not confirmation that the server saved it.

## Import or export a diagram

Open the project menu and choose **Export as JSON** for a complete canvas file,
or **Export editable diagram JSON** for a smaller file that can be edited
without setting coordinates. Both formats can be imported. Importing into a
nonempty canvas asks you to choose **INSERT** or **REPLACE**. Inserted components
receive new IDs and are placed to the right of the existing diagram. Replacing
can be undone.

The Templates page lists editable examples. The Workflow starter includes a
decision with Yes and No outcomes.

## Share with someone

For a guest review, wait for **All changes saved**. Choose **Share project**,
select **1 hour**, **24 hours** or **7 days**, then choose **Create link**
and **Copy**. Anyone with that URL can view the latest saved top-level
diagram, including labels, without an account. Check labels for private
information first. Guests can pan and zoom. Notes, nested canvases and
collaborator details stay private.

Copy the URL before closing the dialog. Meshwork keeps a fingerprint in
Redis and cannot recover the URL. Each project has one active link.
**Replace link** retires the previous URL. **Revoke** stops new requests
immediately. Open guest tabs check again every 30 seconds. Copies already
made by viewers cannot be recalled. A Redis reset can end access early.

### Invite a collaborator

1. As the owner, choose **Share a project** on the dashboard or **Share
   project** in the canvas toolbar. Choose a project if prompted.
2. Enter the verified email address of a Meshwork account. Keep **Can view**
   for a review, or explicitly choose **Can edit** to allow changes.
3. Select **Invite**. The invitation appears on the recipient’s **Home** page
   for seven days. Invitations are delivered inside Meshwork. No email is sent.
4. The recipient chooses **Accept and open** or **Decline**. A pending
   invitation grants no project access.

Use **Cancel invite** to withdraw an invitation. After acceptance, use
**People with access** to change a role or remove a collaborator. Only the
owner can do this, even if someone else can edit. Changes take effect on the
server immediately. An open editor checks its role every 15 seconds while
visible and when it regains focus.

The project card’s **Copy link** copies a private address. Opening that URL
requires existing access. A guest link is separate and always view-only.
To stop both forms of access, remove the collaborator and revoke any active
guest link. See [workspace access](../features/WORKSPACES.md#workspace-permissions).

For an introduction to the code behind projects and canvases, see the
[architecture references](../README.md#reference).
