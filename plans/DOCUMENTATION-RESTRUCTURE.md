# Beginner documentation restructure

Goal: a reader should be able to choose a path, complete a first task, and find
more detail without knowing the repository layout. Keep existing reference URLs
working while introducing clearer entry points. Each milestone is a reviewable
commit or small group of commits.

1. **Information map** — record this plan and define three reader paths: using
   Meshwork, contributing, and operating an installation. Keep task guides,
   reference material, and historical plans distinguishable.
2. **First use** — write a short guide to signing in, opening a workspace,
   editing and saving a canvas, and sharing access. Check UI labels and save
   behavior against the implementation; call out account prerequisites and
   uncertain behavior instead of guessing.
3. **Contributor start** — provide one local setup path, expected results,
   troubleshooting and cleanup, then show how to run a focused test and find
   contribution rules. Check commands against the repository and run safe
   checks where the available environment allows.
4. **Operator start** — explain the local/host distinction, service roles,
   first health checks and the next task guide. Do not turn repository defaults
   into claims about a particular live host.
5. **Navigation and ownership** — make README and docs home point to the three
   paths, distinguish tasks from references, and link existing guides to their
   relevant starting points without deleting working reference URLs.
6. **Review** — verify relative links and anchors, formatting, and documented
   non-destructive commands. Record what was tested and what still needs a
   first-time reader or a real staging environment. Correct inconsistencies in
   separately reviewable follow-up commits.

Completion means these paths and checks exist; it does not mean every older
reference has been audited or that a beginner has successfully used the guides.

## Implementation review

The three starting pages, reader-oriented index, README, and links from relevant
task guides have been added. The contributor walkthrough's example test passed;
`npm run setup` confirmed the existing local configuration, and `docker compose
config --quiet` parsed it. Both script help commands ran without connecting to a
host. Changed Markdown links and anchors, links into the reorganized indexes,
and formatting were checked.

The full fresh-install Docker walkthrough was not run: this workspace already
has containers and data services in use. The project, sharing, and save steps
were checked against source code, not followed in a browser. A first-time reader
has not yet tried these paths, and live AWS deployment and recovery remain
unverified. Arrange those walkthroughs before claiming the procedures or their
readability are validated in those environments. Other references still need
individual review as they are used or changed.
