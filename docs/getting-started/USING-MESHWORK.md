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

## Make an edit and check the save

Use **Add sticky note** in the canvas toolbar, then move the note on the canvas.
The header shows **Saving...**, **All changes saved**, or **Unsaved changes**.
Wait for **All changes saved**, then reopen the project to check your edit is
still there. Automatic saving requires a working connection.

If you see **Saving paused**, choose **Review**. The app can export the local
draft before loading the saved server version. Loading that version replaces
the draft in the editor, so export first if you want to keep your work. A local
browser draft is a recovery aid, not confirmation that the server saved it.

## Share with someone

The project owner can choose **Share project** in the editor, enter the email
address of an existing verified account, choose **Can view** or **Can edit**,
and select **Add**. Viewers can open the project; editors can make changes.
Only the owner can manage direct collaborators. If the person cannot be added,
check the address and account verification with them. For detailed access
rules, see [workspace access](../features/WORKSPACES.md#workspace-permissions).

For an introduction to the code behind projects and canvases, see the
[architecture references](../README.md#reference).
