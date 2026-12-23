These parts of the app's code make up its menus, pages and settings, and switch parts of it on and off. Of most files only the lines around a switch are shown:

{{code}}
{{known}}
Work out how a customer gets to each part of the app and what hides it, and return each as:

- "what": the part, as it is called on screen: a page, a section of the settings, a group of controls, a command.
- "rule": the way there by the names on screen ("Settings > Network"), and what must be true for it to be there: a feature that has to be switched on, with the name of the setting and who switches it (a customer in the app, or whoever runs the server); another setting that shows it, such as an advanced mode; a plan; a platform. "Not there" when the code has it switched off for everyone.
- "files": the paths of the files that show it.

A switch that hides a whole section hides everything in it: say so for the section. Leave out what a tester or developer switches, and what you can't work out from these lines. At most 100, those with a condition first. An app without them has an empty list.
