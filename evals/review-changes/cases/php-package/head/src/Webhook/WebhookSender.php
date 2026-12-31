<?php

declare(strict_types=1);

namespace App\Webhook;

use Fernway\CourierQueue\Dispatcher;
use Fernway\CourierQueue\Message;

final class WebhookSender
{
    private const ATTEMPTS = 10;

    public function __construct(private readonly Dispatcher $dispatcher)
    {
    }

    /** @param array<string, mixed> $event */
    public function send(string $url, array $event): void
    {
        $body = json_encode($event, JSON_THROW_ON_ERROR);

        $this->dispatcher->dispatch(new Message($url, $body), self::ATTEMPTS);
    }
}
