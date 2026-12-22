These parts of the app's code decide who may do what, or ask for it. Of most files only the lines around such a question are shown:

{{code}}
{{known}}
Work out the rules as they are for customers, and return each as:

- "what": the action, or a group of actions with the same rule, in plain words: "edit or delete a song", "change the branding". Name the thing and the action, never the function.
- "who": everyone who may, exactly: roles by name, "the owner of the playlist", "anyone who can open it", "any signed-in user"; and the plan or edition when the rule needs one or differs between them ("on Plus only the owner of the song; without it, anyone who can manage songs"). A permission is not an answer: look up which roles have it, on each plan, and write those ("admins and managers"), never "users with the … permission". Only when customers themselves give people single permissions by name, write that name. When these lines don't say which roles have it, say in plain words what it allows ("people who may manage songs, such as admins").
- "files": the paths of the files that show it.

Follow each question to its answer: a route or a controller names a check, a policy holds it, a role or a plan is defined elsewhere. When the code that carries out an action and a screen differ, the former is the rule. Leave out what every signed-in user may do with their own things, what no customer meets, what holds only on a demonstration site, and what you can't work out from these lines. At most 120 rules, the most used actions first. An app without such rules has an empty list.
