import type pg from 'pg';

/**
 * Bootstrap rows (spec 10.1): the platform config with the gate closed, and the launch game.
 * No pricing row and no admin are created here. Safe to run again.
 */
export async function seed(client: pg.Client, supportEmail: string): Promise<void> {
  await client.query(
    `insert into platform_config
       (id, is_platform_live, player_coming_soon_headline, player_coming_soon_subtext,
        partner_coming_soon_headline, partner_coming_soon_subtext, support_email, grievance_name, grievance_email)
     values (1, false, 'Launching shortly', 'PhirSe is almost ready. Come back soon to play and win.',
             'Partner portal launching soon', 'We are getting ready for cafes. Check back shortly.', $1,
             'ByteFwd Support', $1)
     on conflict (id) do nothing`,
    [supportEmail],
  );
  await client.query(
    `insert into games (id, name, description)
     values ('perfect-pour', 'Perfect Pour', 'Pour the chai and stop at the line.')
     on conflict (id) do nothing`,
  );
}
