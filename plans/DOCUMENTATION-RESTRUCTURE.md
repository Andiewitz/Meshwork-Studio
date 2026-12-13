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
