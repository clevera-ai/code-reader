These parts of the app's code decide who may do what, or ask for it. Of most files only the lines around such a question are shown:

{{code}}
{{known}}
Work out the rules as they are for customers, and return each as:

- "what": the action, or the page, in plain words: "edit or delete a song", "open the page of a member". Never the function. Put actions together only when exactly the same people may do them.
- "rule": everyone who may, exactly: roles by name, "the owner of the playlist", "anyone who can open it"; and the plan or edition when the rule needs one or differs between them. A permission is not an answer: look up which roles have it and write all of them. Only when customers themselves give people single permissions by name, write that name.
- "files": the paths of the files that show it.

Know which check has the last word. In most frameworks a hook that runs before the others decides over them, and one that runs after them only decides what no other check answered: with a policy that says no, it changes nothing, so a role named only there is not an exception to that policy. Having every permission passes a question for a permission, not one for the owner. A rule such as "admins may do everything" is only right when nothing asks for more; look at each action by itself, and at the tests' names when they are there.

Follow each question to its answer: a route or a controller names a check, a policy holds it, a role or a plan is defined elsewhere. An action can have several checks in its way: one for the page it is on, one for itself. Give a rule to each, also to opening the page. When the code that carries out an action and a screen differ, the former is the rule. When these lines don't say which roles have a permission, say in plain words what it allows.

Leave out what every signed-in user may do with their own things, what no customer meets, what holds only on a demonstration site, and what you can't work out from these lines. At most 120 rules, the most used actions first. An app without such rules has an empty list.
