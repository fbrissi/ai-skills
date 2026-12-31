<?php

declare(strict_types=1);

namespace Acme\Notifications;

final class SendOrderConfirmation
{
    public function __construct(private readonly Mailer $mailer)
    {
    }

    /** @param array<string, int> $payload */
    public function __invoke(array $payload): void
    {
        $this->mailer->queue('order-confirmation', $payload['customer_id'], ['order' => $payload['order_id']]);
    }
}
