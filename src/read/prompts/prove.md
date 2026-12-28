{{beside}}{{change}}These facts are about to be printed. A customer who follows one must succeed, and must not be surprised:

{{facts}}
{{questions}}
Prove each one, under its name (f1, f2…). First copy the evidence from the code above, one line each, exactly as it stands there. Then judge the fact by it.

- "decided_by": the line that makes it true: the check, the number, the default, the call. For a permission, a limit or a result it is in the code that carries out the action, not in the text of a button, a message or a comment, and not in a description of the API or a document, which may be out of date. For a setting it is the line that acts on it: a field, a type, a default or a line that stores it does nothing yet. When all you see are such lines, look the setting up, and drop the fact when nothing acts on it.
- "met_at": the line that puts it in front of a customer: the label, the message, the command, the setting on its page. For something refused, the line with what the customer then sees. A line that only tells the caller of a failure, or gives up so that the next check is tried, is not that: look up who calls it and what other ways in there are, and drop the fact when one of them lets the customer go on. For a message or a window, the line that opens it; for a button in it, the line that gives it that name. A window of the browser itself has the browser's own buttons.
- Code that isn't here. An app is often in several repositories, and a plugin, an extension or a theme runs inside another program: the screen is here, and the server, the core or the host that carries out what it asks for is not. When a look-up finds nothing that carries it out, that is no reason to drop a fact: what a customer can press here is there for them. Then "decided_by" is the line that sends the request or changes the value, "met_at" the control, and the app's own words at the control, in its question or its help text count as evidence for what comes of it. Say no more than these show: no limit, right or side effect that only the missing code could prove. The code that is here and says otherwise still wins.
- "finished_by": only for a fact with steps. "controls" is the text of the last control a customer uses, after which what they did is kept, as the steps name it, one entry for each when either of several does, and "line" the line that shows it. When the code only fills in a form or changes what is on screen for the moment, that is not the end: the button that saves is in another file, and the list above or a look-up tells its name. What comes after it may have no text in the code: letting go of something that was dragged, a choice in a window of the system, a question whose buttons you can't find. The program this one runs inside may bring the button that saves, such as the editor of a content management system. Then it is the last one before that, and the last step says the rest in plain words ("Save the page"). For a command it is the command.
- "needs": every condition in the way, one entry each with its line. Read them off the code, one after the other: the ones around the control ("v-if", "&&", "disabled", a permission directive), those of the tab, menu and page it is on, and each check in the code that carries out the action, up to the last one that can refuse:
  - "role": a role that may, by its name, one entry for every role; none when everyone who can open the screen may;
  - "plan": a plan or edition, by its name;
  - "need": anything else that must be true first, in the words for the field "needs". Go through these: a feature that has to be switched on, or that is off until somebody does, with the name the setting has on screen; the state or the kind of thing the control is offered for, such as only for public songs; another setting or an advanced mode that hides this one; something that must be set up before; the platform. Only what an ordinary customer would run into without knowing while looking at the button;
  - "obvious": a condition that goes without saying, as the rules put it. It is listed all the same, and won't be in the fact.
  They take the place of "roles", "plans" and "needs" in the fact; leave those three empty in a corrected one.
- "way" and "gone": only for facts that a change brought or corrected, as said there; else empty lists.
- "result":
  - "right": the fact says exactly this, and calls each control, page, setting and command what the code calls it on screen.
  - "fix": put the corrected fact in "fact".
  - "drop": the code says otherwise and nothing useful is left; or no customer ever gets there: nothing opens it, the page doesn't have that control, the screen prevents it, it isn't exported or is kept out of the public documentation, it belongs to something that isn't there.
  - "look_up": the deciding line, or the control that finishes it, is not above. Name what to search for under "look_up", up to three: one name in each and nothing around it: a function, constant, setting, permission, key or file as the code writes it, or the text of a label. You will be shown those lines. Leave the other fields empty. When a fact says that something is refused or fails, or when it happens, you must have seen the way that leads there: look up what calls that code, and the functions it calls itself, because another part may do the same thing first and let the customer go on.

Fix a fact when

- its steps leave out something that has to be filled in or chosen, stop before "finished_by", start after the first click that the files or the ways to each part show, such as the tab a field is on, skip the button of a window that hands back what was chosen in it, or ask for something the screen doesn't;
- the sentence says "only", "must", "never" or "all" and there is an exception, or leaves out what the customer loses, or a restart before it counts;
- the sentence begins with who may or what must be true first, instead of with what it is about, or explains what "needs" already say;
- a role, plan, team or edition in it isn't really there; the rest of it stays;
- it describes a label, page, number, default, setting, event or command in place of naming it. When the name can't be said, because it is one that only the code has, such as a variable of the server, drop a fact that is about nothing else, and call it "the server has it switched on" where it is a condition;
- it tells the rule of one app, endpoint, plan or place as if it held for all: name the one it is from;
- it uses a word only programmers have, or says nothing one could act on, such as that a code must be valid;
- "screen" or "area" is not where the customer meets it.
{{last}}
