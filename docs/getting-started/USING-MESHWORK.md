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

The project owner can choose **Share project** in the editor, enter the email
address of an existing verified account, choose **Can view** or **Can edit**,
and select **Add**. Viewers can open the project; editors can make changes.
Only the owner can manage direct collaborators. If the person cannot be added,
check the address and account verification with them. For detailed access
rules, see [workspace access](../features/WORKSPACES.md#workspace-permissions).

For an introduction to the code behind projects and canvases, see the
[architecture references](../README.md#reference).
