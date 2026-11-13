# Widgets

Each widget lives in `widgets/<type>/index.ts` and default-exports a `WidgetModule`
(see `src/widgets/registry.ts`): `type`, `name`, a `props` schema, and
`mount(el, ctx)` returning `{ update, frame?, destroy }`.

**Add a widget:** create `widgets/<type>/index.ts`. It is discovered automatically
(`import.meta.glob`), so there is no registration step. Mark bindable props with
`bindable: true`; lessons reference the widget by `type` and may `bind` props to lab paths.

**Remove a widget:** delete its folder. Lessons that use it then fail validation with a
clear "unknown widget type" message.

A widget that throws in `mount`, `update` or `frame` is replaced by a `.widget-error`
tile; the other widgets keep running.
