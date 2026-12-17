# Blinko language and direction

Blinko lets people write and read notes in multiple languages within the same workspace.

## Language

**Interface language**:
The language used for menus, labels and dates. The interface opens right to left by default in every language.
_Avoid_: Note language

**Text direction**:
The reading order for note content defaults to right to left. Automatic direction follows the first strong character in each paragraph. Readers can also choose right to left or left to right.
_Avoid_: Interface language, alignment

**Direction override**:
A temporary choice of text direction in an open editor. It leaves the saved note and reading preference unchanged.
_Avoid_: Formatting

## Relationships

- **Interface language** and **Text direction** can be chosen independently.
- A **Direction override** takes precedence over the preferred **Text direction** in the editor.

## Example dialogue

> Can I keep the menus in English and write a Hebrew paragraph followed by an English one?
>
> Yes. Select automatic text direction. Each paragraph follows its own text.
