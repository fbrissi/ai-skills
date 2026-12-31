<?php

declare(strict_types=1);

namespace Acme\Loyalty;

interface Accounts
{
    /** Returns null for people who have not joined the program. */
    public function findByPerson(int $personId): ?Account;
}
