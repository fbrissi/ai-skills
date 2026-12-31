<?php

declare(strict_types=1);

namespace Acme\Loyalty;

final class GrantPoints
{
    public function __construct(private readonly Accounts $accounts)
    {
    }

    /** @param array<string, int> $payload */
    public function __invoke(array $payload): void
    {
        $account = $this->accounts->findByPerson($payload['customer_id'] ?? 0);

        $account?->credit(intdiv($payload['total_cents'], 100), $payload['order_id']);
    }
}
