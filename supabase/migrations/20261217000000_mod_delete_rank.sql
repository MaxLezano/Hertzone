-- Moderación por rango al borrar mensajes y adjuntos ajenos.
-- Antes bastaba con ser moderador (has_rank 1): un moderador podía borrar mensajes y archivos del
-- dueño o de un admin. Ahora sólo se borran los de rangos menores al propio. Quien ya no es miembro
-- tiene rango -1, así que sus mensajes los puede borrar cualquier moderador.
begin;

drop policy if exists "messages: author or mods delete" on public.messages;
create policy "messages: author or mods delete" on public.messages
  for delete to authenticated
  using (
    author_id = auth.uid()
    or (
      public.has_rank(server_id, 1)
      and public.member_rank(server_id, author_id) < public.member_rank(server_id, auth.uid())
    )
  );

drop policy if exists "attachments: owner or mods delete" on storage.objects;
create policy "attachments: owner or mods delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'attachments'
    and (
      owner_id = auth.uid()::text
      or (
        public.has_rank(public.attachment_server(name), 1)
        and public.member_rank(public.attachment_server(name), nullif(owner_id, '')::uuid)
          < public.member_rank(public.attachment_server(name), auth.uid())
      )
    )
  );

commit;

notify pgrst, 'reload schema';
