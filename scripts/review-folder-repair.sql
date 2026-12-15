-- Review the returned IDs before applying any repairs. Reparent one reviewed
-- folder per cycle to the root, then validate the FK after an empty report.
WITH RECURSIVE chain(root,id,parent_id,owner,path,cycle) AS (
 SELECT id,id,parent_id,user_id,ARRAY[id],false FROM collections
 UNION ALL
 SELECT c.root,p.id,p.parent_id,c.owner,c.path||p.id,p.id=ANY(c.path)
 FROM chain c JOIN collections p ON p.id=c.parent_id AND p.user_id IS NOT DISTINCT FROM c.owner WHERE NOT c.cycle
)
SELECT DISTINCT root,path,cycle FROM chain c WHERE cycle OR
(parent_id IS NOT NULL AND NOT EXISTS(SELECT FROM collections p WHERE p.id=c.parent_id AND p.user_id IS NOT DISTINCT FROM c.owner));
-- UPDATE collections SET parent_id=NULL WHERE id IN (reviewed IDs);
-- ALTER TABLE collections VALIDATE CONSTRAINT collection_parent_fk;
