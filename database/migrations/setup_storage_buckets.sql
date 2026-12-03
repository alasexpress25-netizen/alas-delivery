-- Crear bucket (público)
INSERT INTO storage.buckets (id, name, public)
VALUES ('menu-images', 'menu-images', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- Cualquiera puede VER las imágenes (lectura pública)
CREATE POLICY "Public read menu-images"
ON storage.objects FOR SELECT
USING (bucket_id = 'menu-images');

-- Solo usuarios autenticados pueden SUBIR imágenes
CREATE POLICY "Auth upload menu-images"
ON storage.objects FOR INSERT
WITH CHECK (
  bucket_id = 'menu-images'
  AND auth.role() = 'authenticated'
);

-- Solo usuarios autenticados pueden ACTUALIZAR imágenes
CREATE POLICY "Auth update menu-images"
ON storage.objects FOR UPDATE
USING (
  bucket_id = 'menu-images'
  AND auth.role() = 'authenticated'
);

-- Solo usuarios autenticados pueden BORRAR imágenes
CREATE POLICY "Auth delete menu-images"
ON storage.objects FOR DELETE
USING (
  bucket_id = 'menu-images'
  AND auth.role() = 'authenticated'
);
