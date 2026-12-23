CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS groups(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE, access_hash text NOT NULL, admin_hash text NOT NULL, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), group_id uuid NOT NULL REFERENCES groups, admin boolean NOT NULL DEFAULT false, expires_at timestamptz NOT NULL DEFAULT now()+interval '30 days');
CREATE TABLE IF NOT EXISTS auth_attempts(key text PRIMARY KEY, attempts int NOT NULL DEFAULT 0, reset_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes');
CREATE TABLE IF NOT EXISTS members(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),group_id uuid NOT NULL REFERENCES groups,name text NOT NULL,avatar text,active boolean DEFAULT true,eligible boolean DEFAULT true,created_at timestamptz DEFAULT now(), UNIQUE(group_id,name));
CREATE TABLE IF NOT EXISTS settings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),group_id uuid UNIQUE NOT NULL REFERENCES groups,value jsonb NOT NULL DEFAULT '{"price":40000,"cutoff":"10:30","maxItems":3,"payment":true}');
CREATE TABLE IF NOT EXISTS menus(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),group_id uuid NOT NULL REFERENCES groups,date date NOT NULL,cutoff timestamptz NOT NULL,status text NOT NULL DEFAULT 'open',price integer NOT NULL CHECK(price>=0),created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),UNIQUE(group_id,date));
CREATE TABLE IF NOT EXISTS menu_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),menu_id uuid NOT NULL REFERENCES menus,name text NOT NULL,category text NOT NULL,position int NOT NULL,price integer CHECK(price>=0),sold_out boolean DEFAULT false,active boolean DEFAULT true,standalone boolean NOT NULL DEFAULT false,image_url text);
CREATE TABLE IF NOT EXISTS dish_catalog(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),group_id uuid NOT NULL REFERENCES groups,name text NOT NULL,name_key text NOT NULL,category text NOT NULL DEFAULT 'Món chính',price integer CHECK(price>=0),standalone boolean NOT NULL DEFAULT false,image_url text,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),UNIQUE(group_id,name_key));
CREATE TABLE IF NOT EXISTS orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),menu_id uuid NOT NULL REFERENCES menus,member_id uuid NOT NULL REFERENCES members,session_id uuid NOT NULL REFERENCES sessions,portions jsonb NOT NULL,paid boolean DEFAULT false,late boolean NOT NULL DEFAULT false,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),UNIQUE(menu_id,member_id));
CREATE TABLE IF NOT EXISTS order_portions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE,quantity integer NOT NULL CHECK(quantity>0),price integer NOT NULL CHECK(price>=0),note text NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS order_portion_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),portion_id uuid NOT NULL REFERENCES order_portions ON DELETE CASCADE,item_id uuid NOT NULL REFERENCES menu_items,name text NOT NULL);
CREATE TABLE IF NOT EXISTS spin_history(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),menu_id uuid NOT NULL REFERENCES menus,member_id uuid NOT NULL REFERENCES members,candidates jsonb NOT NULL,reason text NOT NULL DEFAULT '',created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS pickup_history(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),menu_id uuid UNIQUE NOT NULL REFERENCES menus,spin_id uuid NOT NULL REFERENCES spin_history,member_id uuid NOT NULL REFERENCES members,confirmed_by uuid NOT NULL REFERENCES sessions,created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid REFERENCES orders ON DELETE SET NULL,paid boolean NOT NULL,confirmed_by uuid NOT NULL REFERENCES sessions,created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS activity_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),group_id uuid NOT NULL REFERENCES groups,session_id uuid REFERENCES sessions,action text NOT NULL,created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS menu_revisions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),menu_id uuid NOT NULL REFERENCES menus,content jsonb NOT NULL,created_at timestamptz DEFAULT now());
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='groups_name_key') THEN ALTER TABLE groups ADD CONSTRAINT groups_name_key UNIQUE(name); END IF;
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='menus' AND column_name='updated_at') THEN ALTER TABLE menus ADD COLUMN updated_at timestamptz DEFAULT now(); END IF;
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='members' AND column_name='avatar') THEN ALTER TABLE members ADD COLUMN avatar text; END IF;
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='orders' AND column_name='late') THEN ALTER TABLE orders ADD COLUMN late boolean NOT NULL DEFAULT false; END IF;
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='menu_items' AND column_name='standalone') THEN ALTER TABLE menu_items ADD COLUMN standalone boolean NOT NULL DEFAULT false; END IF;
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='menu_items' AND column_name='image_url') THEN ALTER TABLE menu_items ADD COLUMN image_url text; END IF;
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='dish_catalog' AND column_name='image_url') THEN ALTER TABLE dish_catalog ADD COLUMN image_url text; END IF;
END $$;
CREATE TABLE IF NOT EXISTS dish_catalog(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),group_id uuid NOT NULL REFERENCES groups,name text NOT NULL,name_key text NOT NULL,category text NOT NULL DEFAULT 'Món chính',price integer CHECK(price>=0),standalone boolean NOT NULL DEFAULT false,image_url text,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),UNIQUE(group_id,name_key));
UPDATE settings SET value=jsonb_set(value,'{price}','40000'::jsonb)
WHERE value->>'price'='35000';
CREATE INDEX IF NOT EXISTS orders_menu ON orders(menu_id);
CREATE INDEX IF NOT EXISTS members_group ON members(group_id);
CREATE INDEX IF NOT EXISTS dish_catalog_group ON dish_catalog(group_id);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['groups','sessions','auth_attempts','members','settings','menus','menu_items','dish_catalog','orders','order_portions','order_portion_items','spin_history','pickup_history','payments','activity_logs','menu_revisions'] LOOP EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t); END LOOP; END $$;
-- Accès exclusivement via backend PostgreSQL privilégié. Aucune politique publique anon/authenticated.

