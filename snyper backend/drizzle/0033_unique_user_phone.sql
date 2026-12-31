DO $$
BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_phone_unique" UNIQUE ("phone");
EXCEPTION WHEN unique_violation THEN
  RAISE unique_violation USING MESSAGE = 'Resolve duplicate user phone numbers before enabling phone uniqueness.';
END;
$$;
