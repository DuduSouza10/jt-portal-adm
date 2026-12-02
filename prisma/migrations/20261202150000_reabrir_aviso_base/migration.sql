-- E29: quem respondeu "base errada" na primeira versão do aviso (só mandava mensagem nas Dúvidas, não trocava a base)
-- volta a ver o aviso, que agora troca a base sozinho. Só quem ainda não confirmou de novo depois disso.
UPDATE "User" u SET "baseConfirmadaEm" = NULL
WHERE u."baseConfirmadaEm" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "AuditLog" a
    WHERE a."entityId" = u."id" AND a."action" = 'usuario.confirmarBase' AND a."summary" LIKE '%disse que a base está errada%'
  )
  AND NOT EXISTS (
    SELECT 1 FROM "AuditLog" b
    WHERE b."entityId" = u."id" AND b."action" = 'usuario.confirmarBase' AND (b."summary" LIKE '%trocou a base sozinho%' OR b."summary" LIKE '%confirmou a base%')
  );
